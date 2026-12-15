//! Opt in explicitly. No credentials, titles or media paths are printed.
use musicdown_core::{Core, Pipe};
use serde_json::{json, Value};
use std::{env, fs, path::PathBuf, process::Command};

#[test]
#[ignore = "requires QQ Music login and MUSICDOWN_PYTHON"]
fn live_library() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let mut command = Command::new(env::var_os("MUSICDOWN_PYTHON").unwrap());
    command.current_dir(root).args(["-m", "desktop.worker"]);
    let mut core = Core::new(Pipe::spawn(&mut command).unwrap());
    let session = core.invoke("session_get", json!({})).unwrap();
    let sid = &session["sessionId"];
    assert!(sid.is_string());
    let mut args = json!({"sessionId":sid});
    let mut pages = 0;
    let mut items = Vec::new();
    let last = loop {
        let page = core.invoke("favorites_page", args.clone()).unwrap();
        pages += 1;
        items.extend(page["items"].as_array().unwrap().iter().cloned());
        if page["nextCursor"].is_null() {
            break page;
        }
        args["cursor"] = page["nextCursor"].clone();
    };
    let available: Vec<&Value> = items.iter().filter(|s| s["mid"] != "").collect();
    println!(
        "pages={pages} reported={} rows={} available={} covers={}",
        last["total"],
        items.len(),
        available.len(),
        items.iter().filter(|s| s["coverUrl"].is_string()).count()
    );
    assert!(!core.run_next());
    for kind in ["song", "album", "playlist"] {
        let page = core
            .invoke(
                "search",
                json!({"sessionId":sid,"kind":kind,"keyword":"music"}),
            )
            .unwrap();
        assert!(!page["items"].as_array().unwrap().is_empty());
        if kind != "song" {
            let collection = core
                .invoke(
                    "collection_page",
                    json!({"sessionId":sid,"kind":kind,"id":page["items"][0]["id"]}),
                )
                .unwrap();
            println!(
                "{kind} rows={}",
                collection["items"].as_array().unwrap().len()
            );
        }
    }
    let daily = core
        .invoke("collection_page", json!({"sessionId":sid,"kind":"daily"}))
        .unwrap();
    println!("daily rows={}", daily["items"].as_array().unwrap().len());

    if env::var("MUSICDOWN_TEST_DOWNLOAD").as_deref() != Ok("1") {
        return;
    }
    let Some((first, last_song)) = available.first().zip(available.last()) else {
        return;
    };
    let dir = env::temp_dir().join(format!("musicdown-live-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    struct Cleanup(PathBuf);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }
    let _guard = Cleanup(dir.clone());
    let dest = core.authorize(dir.clone()).unwrap();
    let batch=core.invoke("download_start",json!({"sessionId":sid,"listId":last["listId"],
        "selectedMids":[first["mid"],last_song["mid"],first["mid"]],"requestId":"live","quality":"128","concurrency":2,
        "destinationId":dest["destinationId"]})).unwrap();
    assert!(core.run_next());
    let stream = core.invoke("play_resolve", json!({"sessionId":sid,
        "listId":last["listId"],"mid":first["mid"]})).unwrap();
    assert!(stream["url"].as_str().unwrap().starts_with("https://"));
    while core.run_next() {}
    let tasks = core
        .invoke(
            "download_list",
            json!({"sessionId":sid,"batchId":batch["batchId"]}),
        )
        .unwrap();
    assert_eq!(
        tasks.as_array().unwrap().len(),
        if first == last_song { 1 } else { 2 }
    );
    for task in tasks.as_array().unwrap() {
        println!(
            "state={} quality={} bytes={} error={}",
            task["state"], task["qualityUsed"], task["bytesDone"], task["errorCode"]
        );
        assert_eq!(task["state"], "succeeded");
        let path = task["outputPath"].as_str().unwrap();
        if env::var("MUSICDOWN_VERIFY_AUDIO").as_deref() == Ok("1") {
            let decoded = Command::new("ffmpeg")
                .args([
                    "-v", "error", "-xerror", "-i", path, "-map", "0:a:0", "-f", "null", "-",
                ])
                .output()
                .unwrap();
            assert!(decoded.status.success());
            let probe = Command::new("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-show_entries",
                    "format_tags:stream=codec_name,codec_type",
                    "-of",
                    "json",
                    path,
                ])
                .output()
                .unwrap();
            let data: Value = serde_json::from_slice(&probe.stdout).unwrap();
            let streams = data["streams"].as_array().unwrap();
            let tags = data["format"]["tags"].as_object().unwrap();
            println!(
                "decoded=true cover={} lyrics={} title={}",
                streams.iter().any(|s| s["codec_type"] == "video"),
                tags.keys().any(|k| k.to_lowercase().contains("lyrics")),
                tags.contains_key("title")
            );
        }
        assert!(
            fs::metadata(task["outputPath"].as_str().unwrap())
                .unwrap()
                .len()
                > 0
        );
    }
    assert_eq!(
        fs::read_dir(dir.join("我喜欢")).unwrap().count(),
        tasks.as_array().unwrap().len()
    );
}
