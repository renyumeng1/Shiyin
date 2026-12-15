//! Platform-independent state. Drive on a dedicated thread, prioritizing commands
//! between run_next calls so logout discards the rest of a batch.
mod pipe;
mod runtime;
pub use pipe::Pipe;
pub use runtime::Runtime;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;

pub type Result = std::result::Result<Value, &'static str>;
pub trait Adapter: Send {
    fn call(&mut self, command: &str, args: Value, emit: &mut dyn FnMut(Value)) -> Result;
}

pub fn error(code: &str) -> Value {
    json!({"code":code,"retryable":matches!(code,"NETWORK"|"RATE_LIMITED"|"INCOMPLETE_PAGE"|"IO"|"UNAVAILABLE")})
}

const INVALID: &str = "INVALID_SELECTION";
const INCOMPLETE: &str = "INCOMPLETE_PAGE";
fn field<'a>(v: &'a Value, key: &str) -> std::result::Result<&'a str, &'static str> {
    v[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(INVALID)
}

#[derive(Default)]
struct List {
    playlist_title: Option<String>,
    query: Value,
    items: HashMap<String, Value>,
    pages: Vec<Value>,
    count: u64,
    total: Option<u64>,
}
impl List {
    fn append(&mut self, id: &str, response: Value) -> Result {
        let rows = response["items"].as_array().ok_or(INCOMPLETE)?;
        let count = self.count + rows.len() as u64;
        let reported = match &response["total"] {
            Value::Null => None,
            t => Some(t.as_u64().ok_or(INCOMPLETE)?).filter(|n| *n > 0 || count == 0),
        };
        let playlists = self.query["command"] == "favorite_playlists";
        let total = if playlists && response["end"] == true { Some(count) } else { reported.or(self.total) };
        if self.total.is_some() && self.total != total
            || total.is_some_and(|n| n < count || (rows.is_empty() && n > count))
        {
            return Err(INCOMPLETE);
        }
        let collections = playlists || (self.query["command"] == "search" && self.query["args"]["kind"] != "song");
        let key = if collections { "id" } else { "mid" };
        let mut fresh = HashSet::new();
        let mut items = Vec::new();
        for row in rows {
            let mid = row[key].as_str().ok_or(INCOMPLETE)?;
            if mid.is_empty() && !collections && row["qualities"] == json!([]) {
                items.push(row.clone());
            } else if mid.trim().is_empty() {
                return Err(INCOMPLETE);
            } else if !self.items.contains_key(mid) && fresh.insert(mid) {
                items.push(row.clone());
            }
        }
        if !rows.is_empty()
            && (items.is_empty()
                || self
                    .pages
                    .iter()
                    .any(|p| p["items"].as_array() == Some(rows)))
        {
            return Err(INCOMPLETE);
        }
        let finished = total.map_or(rows.is_empty() || response["end"] == true, |n| count == n);
        let cursor = (!finished).then(|| format!("{id}:{}", self.pages.len() + 1));
        let page = json!({"listId":id,"items":items,"total":total,"nextCursor":cursor});
        for row in items {
            let mid = row[key].as_str().unwrap();
            if !mid.is_empty() {
                self.items.insert(mid.to_owned(), row);
            }
        }
        self.count = count;
        self.total = total;
        self.pages.push(page.clone());
        Ok(page)
    }
}

#[derive(Default)]
struct Session {
    concurrency: usize,
    active: HashSet<usize>,
    id: Option<String>,
    lists: HashMap<String, List>,
    latest: HashMap<String, String>,
    batches: HashMap<String, (Value, String)>,
    tasks: Vec<Value>,
    queue: VecDeque<(usize, Value)>,
    watch: Option<Box<dyn Fn(Value) + Send>>,
}

pub struct Core<A> {
    destinations: HashMap<String, PathBuf>,
    adapter: A,
    seq: u64,
    session: Session,
}
impl<A: Adapter> Core<A> {
    pub fn new(adapter: A) -> Self {
        Self {
            destinations: HashMap::new(),
            adapter,
            seq: 0,
            session: Session::default(),
        }
    }
    fn id(&mut self) -> String {
        self.seq += 1;
        self.seq.to_string()
    }
    fn check(&self, id: &str) -> std::result::Result<(), &'static str> {
        if self.session.id.as_deref() != Some(id) {
            Err("AUTH_REQUIRED")
        } else {
            Ok(())
        }
    }
    /// Called only by the native directory picker.
    pub fn authorize(&mut self, path: PathBuf) -> Result {
        if !path.is_absolute() || !path.is_dir() {
            return Err("IO");
        }
        let id = self.id();
        self.destinations.insert(id.clone(), path.clone());
        Ok(json!({"destinationId":id,"displayPath":path}))
    }
    pub fn watch(&mut self, id: &str, send: impl Fn(Value) + Send + 'static) -> Result {
        self.check(id)?;
        self.session.watch = Some(Box::new(send));
        Ok(Value::Null)
    }
    pub fn invoke(&mut self, cmd: &str, args: Value) -> Result {
        let result = self.execute(cmd, args);
        if matches!(result, Err("AUTH_EXPIRED")) {
            self.session = Session::default();
        }
        result
    }
    fn execute(&mut self, cmd: &str, args: Value) -> Result {
        match cmd {
            "session_get" | "logout" | "login_start" | "login_poll" | "login_verify"
            | "login_cancel" => {
                let reply = self.adapter.call(cmd, args, &mut |_| {})?;
                let session = if matches!(cmd, "session_get" | "logout") {
                    &reply
                } else {
                    &reply["session"]
                };
                if !session.is_null() {
                    let id = session["sessionId"].as_str().map(String::from);
                    if id != self.session.id {
                        self.session = Session {
                            id,
                            ..Default::default()
                        };
                    }
                }
                return Ok(reply);
            }
            _ => self.check(field(&args, "sessionId")?)?,
        }
        match cmd {
            "favorites_page" | "favorite_playlists" | "collection_page" | "search" => self.page(cmd, args),
            "library_cached" | "library_refresh" => {
                let kind = field(&args, "kind")?;
                let mut params = json!({"sessionId":self.session.id});
                let source = match kind {
                    "favorites" => "favorites_page",
                    "daily" => { params["kind"] = json!("daily"); "collection_page" }
                    _ => return Err(INVALID),
                };
                let raw = self.adapter.call(cmd, json!({"sessionId":self.session.id,"kind":kind}), &mut |_| {})?;
                if raw.is_null() || raw["pending"] == true { return Ok(raw); }
                if let Some(previous) = self.session.latest.get(kind).and_then(|id| self.session.lists.get(id)) {
                    let first = &previous.pages[0];
                    if first["items"] == raw["items"] && first["total"] == raw["total"] {
                        return Ok(first.clone());
                    }
                }
                let id = self.id();
                let mut list = List { query: json!({"command":source,"args":params}), ..Default::default() };
                let page = list.append(&id, raw)?;
                self.session.latest.insert(kind.to_owned(), id.clone());
                self.session.lists.insert(id, list);
                Ok(page)
            }
            "play_resolve" | "lyrics_get" => {
                let list = self.session.lists.get(field(&args, "listId")?).ok_or("STALE_LIST")?;
                let mid = field(&args, "mid")?;
                if !list.items.get(mid).is_some_and(|song| song["mid"] == mid) {
                    return Err(INVALID);
                }
                self.adapter.call(cmd, json!({"sessionId":self.session.id, "mid":mid, "quality":args["quality"]}), &mut |_| {})
            }
            "download_start" => self.start(args),
            "download_list" => Ok(Value::Array(self.tasks(&args["batchId"]))),
            "download_clear" => {
                // The worker reports progress by index. Preserve live slots until idle.
                let mut removed = vec![];
                for task in &mut self.session.tasks {
                    if matches!(task["state"].as_str(), Some("succeeded" | "failed")) {
                        removed.push(task["taskId"].take());
                        *task = Value::Null;
                    }
                }
                if self.session.active.is_empty() && self.session.queue.is_empty() {
                    self.session.tasks.clear();
                }
                Ok(json!({"removedIds":removed}))
            }
            _ => Err(INVALID),
        }
    }
    fn page(&mut self, cmd: &str, mut args: Value) -> Result {
        let fields = args.as_object_mut().ok_or(INVALID)?;
        let cursor = fields.remove("cursor").unwrap_or_default();
        let allowed: &[&str] = match cmd {
            "favorites_page" | "favorite_playlists" => &["sessionId"],
            "search" => &["sessionId", "kind", "keyword"],
            _ => &["sessionId", "kind", "id", "shareUrl"],
        };
        if fields.keys().any(|k| !allowed.contains(&k.as_str())) {
            return Err(INVALID);
        }
        let query = json!({"command":cmd,"args":args});
        let (id, index) = if cursor.is_null() {
            (self.id(), 0)
        } else {
            let (id, n) = cursor
                .as_str()
                .and_then(|c| c.split_once(':'))
                .ok_or("STALE_LIST")?;
            let index = n.parse::<usize>().map_err(|_| "STALE_LIST")?;
            let list = self.session.lists.get(id).ok_or("STALE_LIST")?;
            if index == 0
                || index > list.pages.len()
                || list.query != query
                || list.pages[index - 1]["nextCursor"] != cursor
            {
                return Err("STALE_LIST");
            }
            if let Some(cached) = list.pages.get(index) {
                return Ok(cached.clone());
            }
            (id.to_owned(), index)
        };
        args["page"] = json!(index + 1);
        let raw = self.adapter.call(cmd, args, &mut |_| {})?;
        if index == 0 {
            let mut list = List {
                playlist_title: raw["playlistTitle"].as_str().map(String::from),
                query,
                ..Default::default()
            };
            let page = list.append(&id, raw)?;
            self.session.lists.insert(id, list);
            Ok(page)
        } else {
            self.session.lists.get_mut(&id).unwrap().append(&id, raw)
        }
    }
    fn tasks(&self, batch: &Value) -> Vec<Value> {
        self.session
            .tasks
            .iter()
            .filter(|t| !t.is_null() && (batch.is_null() || t["batchId"] == *batch))
            .cloned()
            .collect()
    }
    fn start(&mut self, args: Value) -> Result {
        let selected = args["selectedMids"].as_array().ok_or(INVALID)?;
        if selected.is_empty() {
            return Ok(json!({"batchId":null,"tasks":[]}));
        }
        let request = field(&args, "requestId")?;
        if let Some((original, batch)) = self.session.batches.get(request) {
            if original != &args {
                return Err(INVALID);
            }
            return Ok(json!({"batchId":batch,"tasks":self.tasks(&json!(batch))}));
        }
        let quality = field(&args, "quality")?;
        let concurrency = match args.get("concurrency") {
            None => 4,
            Some(v) => v.as_u64().filter(|n| (1..=10).contains(n)).ok_or(INVALID)? as usize,
        };
        if !matches!(
            quality,
            "MASTER" | "ATMOS_2" | "ATMOS_51" | "flac" | "320" | "128" | "m4a"
        ) {
            return Err(INVALID);
        }
        let list = self
            .session
            .lists
            .get(field(&args, "listId")?)
            .ok_or("STALE_LIST")?;
        let directory = self
            .destinations
            .get(field(&args, "destinationId")?)
            .ok_or(INVALID)?;
        let mut seen = HashSet::new();
        let mut jobs = Vec::new();
        for mid in selected {
            let mid = mid.as_str().ok_or(INVALID)?;
            let song = list
                .items
                .get(mid)
                .filter(|s| s["mid"] == mid)
                .ok_or(INVALID)?;
            if seen.insert(mid) {
                let source = match list.query["command"].as_str() {
                    Some("favorites_page") => "favorites",
                    Some("collection_page") => list.query["args"]["kind"].as_str().unwrap_or(""),
                    _ => "search",
                };
                jobs.push(json!({"sessionId":self.session.id,"song":song,"quality":quality,
                    "directory":directory,"source":source,"playlistTitle":list.playlist_title}));
            }
        }
        let batch = self.id();
        self.session.concurrency = concurrency;
        for job in jobs {
            let task = json!({"batchId":batch,"taskId":self.id(),"mid":job["song"]["mid"],"seq":0,
                "state":"queued","bytesDone":0,"bytesTotal":null,"qualityRequested":quality,
                "qualityUsed":null,"outputPath":null,"errorCode":null});
            self.session
                .queue
                .push_back((self.session.tasks.len(), job));
            self.session.tasks.push(task);
        }
        self.session
            .batches
            .insert(request.to_owned(), (args, batch.clone()));
        Ok(json!({"batchId":batch,"tasks":self.tasks(&json!(batch))}))
    }

    fn update_task(&mut self, index: usize, state: &str, data: &Value) {
        let task = &mut self.session.tasks[index];
        let watch = &self.session.watch;
        task["seq"] = json!(task["seq"].as_u64().unwrap() + 1);
        task["state"] = json!(state);
        for key in ["bytesDone", "bytesTotal", "qualityUsed", "outputPath", "errorCode"] {
            if let Some(v) = data.get(key) {
                task[key] = v.clone();
            }
        }
        if let Some(send) = watch {
            send(task.clone());
        }
    }

    // The worker returns after a short poll, so other IPC commands and logout
    // can run while transfers are in flight. Refill individual slots as they free up.
    pub fn run_next(&mut self) -> bool {
        let mut jobs = Vec::new();
        while self.session.active.len() < self.session.concurrency {
            let Some((index, mut job)) = self.session.queue.pop_front() else { break };
            job["index"] = json!(index);
            jobs.push(job);
            self.session.active.insert(index);
            self.update_task(index, "downloading", &Value::Null);
        }
        if self.session.active.is_empty() { return false; }
        let args = json!({"sessionId":self.session.id, "jobs":jobs});
        let result = self.adapter.call("download_tick", args, &mut |_| {});
        match result {
            Ok(Value::Array(events)) => {
                for event in &events {
                    let Some(index) = event["index"].as_u64().map(|n| n as usize) else { continue };
                    if !self.session.active.contains(&index) { continue; }
                    let state = event["state"].as_str().unwrap_or("downloading");
                    if matches!(state, "failed" | "succeeded") {
                        self.session.active.remove(&index);
                    }
                    self.update_task(index, state, event);
                }
            }
            other => {
                let code = other.err().unwrap_or("IO");
                for index in std::mem::take(&mut self.session.active) {
                    self.update_task(index, "failed", &json!({"errorCode":code}));
                }
                if matches!(code, "AUTH_EXPIRED" | "AUTH_REQUIRED") { self.session = Session::default(); }
            }
        }
        true
    }
}
