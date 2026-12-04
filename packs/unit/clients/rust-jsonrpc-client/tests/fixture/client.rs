//! The generated client against (a) a scripted daemon that records the wire lines and (b) the runtime's
//! fixture daemon, a real process, over stdio and a local socket.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use fixture_client::failures::DeclaredFailure;
use fixture_client::client::{GetUserProfileParams, TouchUserParams};
use fixture_client::runtime::transport::Duplex;
use fixture_client::runtime::{CallOptions, ClientConfig, RpcClient};
use fixture_client::Client;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

const TOKEN: &str = "fixture-token";

fn config() -> ClientConfig {
    ClientConfig { token: Some(TOKEN.into()), ..ClientConfig::default() }
}

fn profile(id: &str) -> Value {
    json!({ "id": id, "externalCustomerId": "c1", "displayName": "Ada", "status": "active", "createdAt": "2026-01-01T00:00:00Z" })
}

/// A scripted daemon on an in-memory pipe: records every request line and answers from a fixed table.
fn scripted() -> (Client, Arc<Mutex<Vec<Value>>>) {
    let (client_end, server_end) = tokio::io::duplex(64 * 1024);
    let (read, mut write) = tokio::io::split(server_end);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    tokio::spawn(async move {
        let mut lines = BufReader::new(read).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let message: Value = serde_json::from_str(&line).unwrap();
            log.lock().unwrap().push(message.clone());
            let Some(id) = message.get("id") else { continue };
            let result = match message["method"].as_str().unwrap() {
                "initialize" => json!({ "protocol_version": "1", "daemon_version": "0.1.0", "capabilities": {} }),
                "users.get" => profile("u1"),
                _ => Value::Null,
            };
            let reply = json!({ "jsonrpc": "2.0", "id": id, "result": result });
            write.write_all(format!("{reply}\n").as_bytes()).await.unwrap();
        }
    });
    let (reader, writer) = tokio::io::split(client_end);
    let duplex = Duplex { reader: Box::new(reader), writer: Box::new(writer), child: None };
    let rpc = RpcClient::new(duplex, config());
    (Client::new(rpc), seen)
}

#[tokio::test]
async fn the_wire_carries_the_contracts_method_names_and_named_params() {
    let (client, seen) = scripted();
    client.rpc().initialize().await.unwrap();
    client.get_user_profile(GetUserProfileParams { id: "u1".into() }).await.unwrap();
    client.touch_user(TouchUserParams { id: "u1".into(), reason: "test".into() }).await.unwrap();
    client.ping().await.unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        *seen.lock().unwrap(),
        vec![
            json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocol_version": "1", "client": { "name": "dryv-jsonrpc-client", "version": "0.1.0" }, "token": TOKEN } }),
            json!({ "jsonrpc": "2.0", "method": "initialized" }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "users.get", "params": { "id": "u1" } }),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "users.touch", "params": { "id": "u1", "reason": "test" } }),
            json!({ "jsonrpc": "2.0", "id": 4, "method": "system.ping" }),
        ]
    );
}

async fn exercise(client: &Client) {
    let user = client.get_user_profile(GetUserProfileParams { id: "u1".into() }).await.unwrap();
    assert_eq!(user.display_name, "Ada");

    let error = client.get_user_profile(GetUserProfileParams { id: "nope".into() }).await.unwrap_err();
    assert_eq!(error.code, fixture_client::runtime::error::FAILURE);
    assert!(matches!(DeclaredFailure::from_rpc_error(&error), Some(DeclaredFailure::CoreUserNotFound(Some(_)))));

    let seen = Arc::new(Mutex::new(Vec::<String>::new()));
    let sink = Arc::clone(&seen);
    let subscription = client.on_user_created(move |payload| sink.lock().unwrap().push(payload.id.clone()));
    client.touch_user(TouchUserParams { id: "u9".into(), reason: "e2e".into() }).await.unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    drop(subscription);
    assert_eq!(*seen.lock().unwrap(), vec!["u9".to_owned()]);

    client.ping().await.unwrap();
    let error = client.rpc().call::<Value, Value>("agent.run", &json!({}), CallOptions::default()).await.unwrap_err();
    assert_eq!(error.code, fixture_client::runtime::error::NOT_AVAILABLE);
}

fn daemon() -> String {
    std::env::var("DRYV_FIXTURE_DAEMON").expect("DRYV_FIXTURE_DAEMON points at the runtime's dryv-fixture-daemon")
}

#[tokio::test]
async fn against_the_fixture_daemon_over_stdio() {
    let client = Client::spawn(&daemon(), &[], config()).await.unwrap();
    exercise(&client).await;
    client.close().await;
}

#[tokio::test]
async fn against_the_fixture_daemon_over_a_local_socket() {
    let dir = std::env::temp_dir().join(format!("dryv-rs-client-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("d.sock");
    let mut child = tokio::process::Command::new(daemon())
        .args(["--socket", path.to_str().unwrap()])
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    for _ in 0..100 {
        if path.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let client = Client::connect(path.to_str().unwrap(), config()).await.unwrap();
    exercise(&client).await;
    client.close().await;
    let _ = child.kill().await;
    let _ = std::fs::remove_dir_all(dir);
}
