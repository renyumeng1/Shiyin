#![windows_subsystem = "windows"]

use musicdown_core::{error, Pipe, Runtime};
use serde_json::Value;
use std::process::Command;
use std::{fs, path::PathBuf, time::Duration};
use tauri::{ipc::{Channel, InvokeBody, Request}, Manager, State};

type Host = Runtime<Pipe>;
type Reply = Result<Value, Value>;

// Keep worker waits off the event loop. Only these commands can reach Core::invoke.
macro_rules! forward {
    ($($name:ident),*) => {$(
        #[tauri::command(async)]
        fn $name(host: State<'_, Host>, request: Request<'_>) -> Reply {
            let InvokeBody::Json(args) = request.body() else {
                return Err(error("INVALID_SELECTION"));
            };
            let args = args.clone();
            let cmd = stringify!($name);
            let kind = match cmd {
                "favorites_page" if args["cursor"].is_null() => Some("favorites"),
                "collection_page" if args["kind"] == "daily" && args["shareUrl"].is_null()
                    && args["cursor"].is_null() => Some("daily"),
                _ => None,
            };
            if let Some(kind) = kind {
                // Release the core between polls so cache, playback and downloads keep moving.
                for _ in 0..1000 {
                    let query = serde_json::json!({"sessionId":args["sessionId"],"kind":kind});
                    let page = host.submit(move |core| core.invoke("library_refresh", query)).map_err(error)?;
                    if page["pending"] != true { return Ok(page); }
                    std::thread::sleep(Duration::from_millis(55));
                }
                return Err(error("NETWORK"));
            }
            host.submit(move |core| core.invoke(cmd, args)).map_err(error)
        }
    )*};
}

forward!(session_get, logout, login_start, login_poll, login_verify, login_cancel,
    favorites_page, favorite_playlists, library_cached, search, collection_page,
    play_resolve, lyrics_get, download_start, download_list, download_clear);

#[tauri::command(async)]
fn download_watch(host: State<'_, Host>, session_id: String, on_progress: Channel<Value>) -> Reply {
    host.submit(move |core| core.watch(&session_id, move |task| {
        let _ = on_progress.send(task);
    })).map_err(error)
}

#[tauri::command(async)]
fn destination_restore(host: State<'_, Host>, window: tauri::WebviewWindow) -> Reply {
    let dir = window.path().app_config_dir().map_err(|_| error("IO"))?;
    let Some(path) = fs::read(dir.join("destination.json")).ok()
        .and_then(|data| serde_json::from_slice::<PathBuf>(&data).ok())
        .filter(|path| path.is_absolute() && path.is_dir())
    else { return Ok(Value::Null) };
    host.submit(move |core| core.authorize(path)).map_err(error)
}

#[tauri::command(async)]
fn destination_choose(host: State<'_, Host>, window: tauri::WebviewWindow) -> Reply {
    match rfd::FileDialog::new().set_parent(&window).pick_folder() {
        Some(path) => {
            let dir = window.path().app_config_dir().map_err(|_| error("IO"))?;
            fs::create_dir_all(&dir).map_err(|_| error("IO"))?;
            let data = serde_json::to_vec(&path).map_err(|_| error("IO"))?;
            fs::write(dir.join("destination.json"), data).map_err(|_| error("IO"))?;
            host.submit(move |core| core.authorize(path)).map_err(error)
        }
        None => Ok(Value::Null),
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().resource_dir()?.join("worker");
            let pipe = Pipe::spawn(Command::new(dir.join("musicdown-worker.exe")).current_dir(dir))?;
            app.manage(Runtime::spawn(pipe));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            session_get, logout, login_start, login_poll, login_verify, login_cancel,
            favorites_page, search, collection_page, play_resolve, destination_choose, download_start,
            download_list, download_watch, download_clear, destination_restore,
            favorite_playlists, library_cached, lyrics_get
        ])
        .run(tauri::generate_context!())
        .expect("musicdown startup failed");
}
