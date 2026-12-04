//! The hand-written daemon for the shared fixture contract: implements the generated service trait.

use fixture_daemon::failures::DeclaredFailure;
use fixture_daemon::models::CoreUserProfile;
use fixture_daemon::runtime::{CallContext, RpcResult};
use fixture_daemon::services::core_service::{CoreService, GetUserProfileParams, TouchUserParams};
use fixture_daemon::EmitEvents;
use serde_json::json;

pub struct Service;

fn profile(id: &str) -> CoreUserProfile {
    serde_json::from_value(json!({
        "id": id,
        "externalCustomerId": "c1",
        "displayName": "Ada",
        "status": "active",
        "createdAt": "2026-01-01T00:00:00Z"
    }))
    .expect("the fixture profile matches the generated model")
}

impl CoreService for Service {
    async fn get_user_profile(&self, params: GetUserProfileParams, _context: CallContext) -> RpcResult<CoreUserProfile> {
        if params.id == "u1" {
            Ok(profile("u1"))
        } else {
            Err(DeclaredFailure::CoreUserNotFound(json!(params.id)).into())
        }
    }

    async fn ping(&self, _context: CallContext) -> RpcResult<()> {
        Ok(())
    }

    async fn touch_user(&self, params: TouchUserParams, context: CallContext) -> RpcResult<()> {
        context.emit_user_created(&profile(&params.id));
        Ok(())
    }
}
