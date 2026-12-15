use musicdown_core::{Adapter, Core, Result};

#[test]
fn runtime_drains_queue_and_delivers_progress() {
    let runtime = musicdown_core::Runtime::spawn(Mock(VecDeque::from([
        rows(1..2, 1),
        Ok(json!({"qualityUsed":"128","outputPath":"test.mp3"})),
    ])));
    let (tx, rx) = std::sync::mpsc::channel();
    runtime.submit(move|core|{
        core.invoke("session_get",json!({}))?;
        let list=read(core,Value::Null)?;
        let dest=core.authorize(std::env::temp_dir())?;
        core.watch("s",move|v|{let _=tx.send(v);})?;
        core.invoke("download_start",json!({"sessionId":"s","listId":list["listId"],
            "destinationId":dest["destinationId"],"quality":"128","requestId":"r","selectedMids":["1"]}))
    }).unwrap();
    let event = (0..4)
        .map(|_| rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(event[3]["state"], "succeeded");
}
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

struct Mock(VecDeque<Result>);
impl Adapter for Mock {
    fn call(&mut self, cmd: &str, args: Value, _emit: &mut dyn FnMut(Value)) -> Result {
        if cmd == "session_get" {
            return Ok(json!({"sessionId":"s"}));
        }
        if cmd == "logout" {
            return Ok(json!({"sessionId":null}));
        }
        if cmd == "download_tick" {
            let mut events = vec![];
            for job in args["jobs"].as_array().unwrap() {
                let index = &job["index"];
                assert_eq!(job["source"], "favorites");
                events.push(json!({"index":index,"bytesDone":8,"bytesTotal":null}));
                events.push(json!({"index":index,"state":"processing","qualityUsed":"128"}));
                let mut event = match self.0.pop_front().unwrap() {
                    Ok(mut data) => {data["state"] = json!("succeeded"); data}
                    Err(code) => json!({"state":"failed","errorCode":code}),
                };
                event["index"] = index.clone();
                events.push(event);
            }
            return Ok(json!(events));
        }
        self.0.pop_front().expect("unexpected request")
    }
}

fn setup(replies: Vec<Result>) -> Core<Mock> {
    let mut core = Core::new(Mock(replies.into()));
    core.invoke("session_get", json!({})).unwrap();
    core
}
fn rows(range: std::ops::Range<usize>, total: usize) -> Result {
    Ok(
        json!({"items":range.map(|i|json!({"mid":i.to_string()})).collect::<Vec<_>>(),"total":total}),
    )
}
fn read(core: &mut Core<Mock>, cursor: Value) -> Result {
    core.invoke("favorites_page", json!({"sessionId":"s","cursor":cursor}))
}

#[test]
fn restored_cache_supports_playback_and_cursor_and_unchanged_refresh() {
    let mut core = setup(vec![rows(1..2, 2), rows(1..2, 2), rows(2..3, 2),
        Ok(json!({"lyric":"[00:02]test"})),
        Ok(json!({"items":[{"id":"p"}],"total":2,"end":true}))]);
    let query = json!({"sessionId":"s","kind":"favorites"});
    let first = core.invoke("library_cached", query.clone()).unwrap();
    assert_eq!(core.invoke("library_refresh", query).unwrap(), first);
    let more = read(&mut core, first["nextCursor"].clone()).unwrap();
    assert_eq!(more["listId"], first["listId"]);
    let song = json!({"sessionId":"s","listId":first["listId"],"mid":"2"});
    assert_eq!(core.invoke("lyrics_get", song).unwrap()["lyric"], "[00:02]test");
    let lists = core.invoke("favorite_playlists", json!({"sessionId":"s"})).unwrap();
    assert_eq!(lists["total"], 1);
    assert!(lists["nextCursor"].is_null());
}

#[test]
fn clear_preserves_queued_indices_and_prelogin_destination() {
    let mut core = Core::new(Mock(VecDeque::from([rows(1..3, 2), Err("IO"), Ok(json!({}))])));
    let dest = core.authorize(std::env::temp_dir()).unwrap();
    let sid = json!({"sessionId":"s"});
    core.invoke("session_get", json!({})).unwrap();
    let list = read(&mut core, Value::Null).unwrap();
    let start = json!({"sessionId":"s","listId":list["listId"],"destinationId":dest["destinationId"],
        "quality":"128","requestId":"a","concurrency":1,"selectedMids":["1","2"]});
    core.invoke("download_start", start.clone()).unwrap();
    assert!(core.run_next());
    let removed = core.invoke("download_clear", sid.clone()).unwrap();
    assert_eq!(removed["removedIds"].as_array().unwrap().len(), 1);
    assert!(core.run_next());
    let tasks = core.invoke("download_list", sid.clone()).unwrap();
    assert_eq!(tasks[0]["mid"], "2");
    assert_eq!(tasks[0]["state"], "succeeded");
    core.invoke("download_clear", sid).unwrap();
    assert_eq!(core.invoke("download_start", start).unwrap()["tasks"], json!([]));
    assert!(!core.run_next());
}

#[test]
fn bounded_concurrency_and_playback_scope() {
    let mut core = setup(vec![
        rows(1..4, 3),
        Ok(json!({"quality":"320","url":"fixture"})),
        Ok(json!({})), Err("UNAVAILABLE"), Ok(json!({})),
    ]);
    let page = read(&mut core, Value::Null).unwrap();
    let mut play = json!({"sessionId":"s","listId":page["listId"],"mid":"4"});
    assert_eq!(core.invoke("play_resolve",play.clone()),Err("INVALID_SELECTION"));
    play["mid"] = json!("1");
    assert_eq!(core.invoke("play_resolve",play).unwrap()["quality"],"320");
    assert!(!core.run_next());
    let dest = core.authorize(std::env::temp_dir()).unwrap();
    let mut args = json!({"sessionId":"s","listId":page["listId"],"destinationId":dest["destinationId"],
        "quality":"flac","requestId":"batch","selectedMids":["1","2","3"]});
    for bad in [json!(0), json!(11), json!(1.5), json!("4")] {
        args["concurrency"] = bad;
        assert_eq!(core.invoke("download_start",args.clone()),Err("INVALID_SELECTION"));
    }
    args["concurrency"] = json!(2);
    core.invoke("download_start",args).unwrap();
    assert!(core.run_next());
    let list = core.invoke("download_list",json!({"sessionId":"s"})).unwrap();
    assert_eq!(list[0]["state"], "succeeded");
    assert_eq!(list[1]["state"], "failed");
    assert_eq!(list[2]["state"], "queued");
    assert!(core.run_next());
    assert!(!core.run_next());
}

#[test]
fn zero_and_one_page() {
    for n in [0, 100] {
        let mut core = setup(vec![rows(0..n, n)]);
        let page = read(&mut core, Value::Null).unwrap();
        assert_eq!(page["items"].as_array().unwrap().len(), n);
        assert_eq!(page["nextCursor"], Value::Null);
        assert!(!core.run_next());
    }
}

#[test]
fn pages_retry_without_skips_and_cache_by_cursor() {
    let mut core = setup(vec![
        rows(0..100, 201),
        Err("NETWORK"),
        rows(0..0, 201),
        rows(0..100, 201),
        rows(100..200, 202),
        rows(99..199, 201),
        rows(199..200, 201),
    ]);
    let first = read(&mut core, Value::Null).unwrap();
    let cursor = &first["nextCursor"];
    for code in [
        "NETWORK",
        "INCOMPLETE_PAGE",
        "INCOMPLETE_PAGE",
        "INCOMPLETE_PAGE",
    ] {
        assert_eq!(read(&mut core, cursor.clone()), Err(code));
    }
    let second = read(&mut core, cursor.clone()).unwrap();
    assert_eq!(second["items"].as_array().unwrap().len(), 99);
    assert_eq!(read(&mut core, cursor.clone()).unwrap(), second);
    let last = read(&mut core, second["nextCursor"].clone()).unwrap();
    assert!(last["nextCursor"].is_null());
    assert_eq!(last["listId"], first["listId"]);
    assert_eq!(last["items"][0]["mid"], "199");
    assert!(!core.run_next());
}

#[test]
fn unknown_total_and_unavailable_rows() {
    let mut core = setup(vec![
        Ok(
            json!({"items":[{"mid":"","qualities":[]},{"mid":"","qualities":[]},{"mid":"1"}],"total":0}),
        ),
        rows(2..3, 0),
        rows(0..0, 0),
    ]);
    let first = read(&mut core, Value::Null).unwrap();
    assert!(first["total"].is_null());
    assert_eq!(first["items"].as_array().unwrap().len(), 3);
    let second = read(&mut core, first["nextCursor"].clone()).unwrap();
    let end = read(&mut core, second["nextCursor"].clone()).unwrap();
    assert!(end["nextCursor"].is_null());
}

#[test]
fn atomic_selection_idempotency_and_explicit_retry() {
    let mut core = setup(vec![
        rows(1..4, 3),
        Err("NETWORK"),
        Ok(json!({"qualityUsed":"128","outputPath":"test.mp3"})),
    ]);
    let list = read(&mut core, Value::Null).unwrap();
    let dest = core.authorize(std::env::temp_dir()).unwrap();
    let mut args = json!({"sessionId":"s","listId":list["listId"],"destinationId":dest["destinationId"],
        "quality":"flac","requestId":"r","selectedMids":[]});
    let start = "download_start";
    assert_eq!(
        core.invoke(start, args.clone()).unwrap(),
        json!({"batchId":null,"tasks":[]})
    );
    for invalid in [json!(["1", "4"]), json!([""]), Value::Null] {
        args["selectedMids"] = invalid;
        assert_eq!(core.invoke(start, args.clone()), Err("INVALID_SELECTION"));
    }
    assert!(!core.run_next());
    args["selectedMids"] = json!(["1", "1"]);
    let result = core.invoke(start, args.clone()).unwrap();
    assert_eq!(result["tasks"].as_array().unwrap().len(), 1);
    assert!(core.run_next());
    let failed = core.invoke(start, args.clone()).unwrap();
    assert_eq!(failed["tasks"][0]["errorCode"], "NETWORK");
    assert!(!core.run_next());
    args["quality"] = json!("320");
    assert_eq!(core.invoke(start, args.clone()), Err("INVALID_SELECTION"));
    args["requestId"] = json!("retry");
    let events = Arc::new(Mutex::new(Vec::new()));
    let copy = events.clone();
    core.watch("s", move |v| copy.lock().unwrap().push(v))
        .unwrap();
    core.invoke(start, args.clone()).unwrap();
    assert!(core.run_next());
    let events = events.lock().unwrap();
    assert_eq!(events[2]["state"], "processing");
    assert_eq!(events[3]["state"], "succeeded");
    assert_eq!(events[3]["qualityUsed"], "128");
    assert_eq!(events[3]["seq"], 4);
    args["requestId"] = json!("later");
    core.invoke(start, args.clone()).unwrap();
    core.invoke("logout", json!({})).unwrap();
    assert!(!core.run_next());
    assert_eq!(core.invoke(start, args), Err("AUTH_REQUIRED"));
}

#[test]
fn same_cursor_cannot_change_query_or_supply_account() {
    let mut core = setup(vec![rows(1..2, 0)]);
    let page = read(&mut core, Value::Null).unwrap();
    assert_eq!(
        core.invoke(
            "search",
            json!({"sessionId":"s","keyword":"x","kind":"song","cursor":page["nextCursor"]})
        ),
        Err("STALE_LIST")
    );
    assert_eq!(
        core.invoke("favorites_page", json!({"sessionId":"s","musicid":"x"})),
        Err("INVALID_SELECTION")
    );
}
