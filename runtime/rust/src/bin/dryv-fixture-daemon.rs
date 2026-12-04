//! A daemon for the runtime's end-to-end tests: serves the fixture contract on stdio.

use std::sync::Arc;

use dryv_jsonrpc_runtime::server::{serve_stdio, ServerConfig};
use dryv_jsonrpc_runtime::testing::{FixtureHandler, FIXTURE_TOKEN};

#[tokio::main]
async fn main() {
    let config = ServerConfig {
        daemon_version: "0.1.0".into(),
        token: Some(FIXTURE_TOKEN.into()),
    };
    serve_stdio(Arc::new(FixtureHandler), &config).await;
}
