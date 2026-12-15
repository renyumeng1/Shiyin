use crate::{Adapter, Core, Result};
use std::sync::mpsc::{channel, Sender, TryRecvError};

type Request<A> = Box<dyn FnOnce(&mut Core<A>) + Send>;

/// Cloneable host handle. Submit from blocking command handlers, never the window thread.
pub struct Runtime<A> {
    sender: Sender<Request<A>>,
}

impl<A> Clone for Runtime<A> {
    fn clone(&self) -> Self {
        Self {
            sender: self.sender.clone(),
        }
    }
}

impl<A: Adapter + 'static> Runtime<A> {
    pub fn spawn(adapter: A) -> Self {
        let (sender, receiver) = channel::<Request<A>>();
        std::thread::spawn(move || {
            let mut core = Core::new(adapter);
            loop {
                match receiver.try_recv() {
                    Ok(command) => command(&mut core),
                    Err(TryRecvError::Disconnected) => break,
                    Err(TryRecvError::Empty) => {
                        if !core.run_next() {
                            match receiver.recv() {
                                Ok(command) => command(&mut core),
                                Err(_) => break,
                            }
                        }
                    }
                }
            }
        });
        Self { sender }
    }

    pub fn submit(&self, command: impl FnOnce(&mut Core<A>) -> Result + Send + 'static) -> Result {
        let (tx, rx) = channel();
        self.sender
            .send(Box::new(move |core| {
                let _ = tx.send(command(core));
            }))
            .map_err(|_| "IO")?;
        rx.recv().map_err(|_| "IO")?
    }
}
