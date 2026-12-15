use crate::{Adapter, Result};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdout, Command, Stdio};

pub struct Pipe {
    child: Child,
    reader: BufReader<ChildStdout>,
    sequence: u64,
}

impl Pipe {
    /// The host supplies a trusted bundled executable. Never take a command from IPC.
    pub fn spawn(command: &mut Command) -> std::io::Result<Self> {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let reader = BufReader::new(child.stdout.take().unwrap());
        Ok(Self {
            child,
            reader,
            sequence: 0,
        })
    }
}

impl Adapter for Pipe {
    fn call(&mut self, command: &str, args: Value, emit: &mut dyn FnMut(Value)) -> Result {
        self.sequence += 1;
        let id = self.sequence;
        let request = json!({"id":id,"command":command,"args":args});
        writeln!(self.child.stdin.as_mut().ok_or("IO")?, "{request}").map_err(|_| "IO")?;
        loop {
            let mut line = String::new();
            self.reader.read_line(&mut line).map_err(|_| "IO")?;
            let reply: Value = serde_json::from_str(&line).map_err(|_| "IO")?;
            if reply["id"] != id {
                return Err("IO");
            }
            if let Some(event) = reply.get("progress") {
                emit(event.clone());
                continue;
            }
            if let Some(data) = reply.get("result") {
                return Ok(data.clone());
            }
            return Err([
                "NETWORK",
                "AUTH_REQUIRED",
                "AUTH_EXPIRED",
                "RATE_LIMITED",
                "INVALID_SELECTION",
                "INCOMPLETE_PAGE",
                "UNAVAILABLE",
                "IO",
            ]
            .into_iter()
            .find(|code| reply["error"] == *code)
            .unwrap_or("IO"));
        }
    }
}

impl Drop for Pipe {
    fn drop(&mut self) {
        self.child.stdin.take();
        let _ = self.child.wait();
    }
}
