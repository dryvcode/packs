//! Fixture daemon: `fixture-daemon` serves stdio, `fixture-daemon --socket <path>` a local socket.

mod service;

use std::sync::Arc;

use fixture_daemon::runtime::server::{serve_socket, serve_stdio, ServerConfig};
use fixture_daemon::Dispatcher;

#[tokio::main]
async fn main() {
    let config = ServerConfig { daemon_version: "0.1.0".into(), token: Some("fixture-token".into()) };
    let handler = Arc::new(Dispatcher::new(service::Service));
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("--socket") => serve_socket(handler, &args[2], Arc::new(config)).await.expect("socket server"),
        _ => serve_stdio(handler, &config).await,
    }
}
