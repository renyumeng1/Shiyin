#![windows_subsystem = "windows"]

use musicdown_core::{error, Pipe, Runtime};
use serde_json::Value;
use std::process::Command;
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
            host.submit(move |core| core.invoke(stringify!($name), args)).map_err(error)
        }
    )*};
}

forward!(session_get, logout, login_start, login_poll, login_verify, login_cancel,
    favorites_page, search, collection_page, play_resolve, download_start, download_list);

#[tauri::command(async)]
fn download_watch(host: State<'_, Host>, session_id: String, on_progress: Channel<Value>) -> Reply {
    host.submit(move |core| core.watch(&session_id, move |task| {
        let _ = on_progress.send(task);
    })).map_err(error)
}

#[tauri::command(async)]
fn destination_choose(host: State<'_, Host>, window: tauri::WebviewWindow) -> Reply {
    match rfd::FileDialog::new().set_parent(&window).pick_folder() {
        Some(path) => host.submit(move |core| core.authorize(path)).map_err(error),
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
            download_list, download_watch
        ])
        .run(tauri::generate_context!())
        .expect("musicdown startup failed");
}
