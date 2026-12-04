//! Runs the shared conformance transcripts (runtime/transcripts) against the generated dispatcher.

#[path = "../src/bin/fixture-daemon/service.rs"]
mod service;

use std::sync::Arc;
use std::time::Duration;

use fixture_daemon::runtime::server::{serve, ServerConfig};
use fixture_daemon::Dispatcher;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

async fn run(path: std::path::PathBuf) {
    let transcript: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    let (client_end, server_end) = tokio::io::duplex(64 * 1024);
    let (server_read, server_write) = tokio::io::split(server_end);
    let config = ServerConfig { daemon_version: "0.1.0".into(), token: Some("fixture-token".into()) };
    let server = tokio::spawn(async move {
        serve(Arc::new(Dispatcher::new(service::Service)), server_read, server_write, &config).await
    });
    let (read, mut write) = tokio::io::split(client_end);
    let mut lines = BufReader::new(read).lines();
    for (index, step) in transcript["steps"].as_array().unwrap().iter().enumerate() {
        if let Some(send) = step.get("send") {
            let line = send.as_str().map_or_else(|| send.to_string(), str::to_owned);
            write.write_all(format!("{line}\n").as_bytes()).await.unwrap();
        } else {
            let got = tokio::time::timeout(Duration::from_secs(5), lines.next_line()).await.unwrap().unwrap();
            let mut got: Value = serde_json::from_str(&got.expect("daemon closed early")).unwrap();
            if step["recv"]["error"]["message"] == "*" && got["error"].is_object() {
                got["error"]["message"] = json!("*");
            }
            assert_eq!(got, step["recv"], "{}: step {index}", path.display());
        }
    }
    drop(write);
    drop(lines);
    let _ = tokio::time::timeout(Duration::from_secs(5), server).await;
}

#[tokio::test]
async fn shared_transcripts_pass_against_the_generated_server() {
    let dir = std::env::var("DRYV_TRANSCRIPTS").expect("DRYV_TRANSCRIPTS points at runtime/transcripts");
    let mut count = 0;
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|ext| ext == "json") {
            run(path).await;
            count += 1;
        }
    }
    assert!(count >= 6);
}
