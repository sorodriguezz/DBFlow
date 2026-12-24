//! Shared by everything that opens a connection: HTTP clients built once, and transport errors
//! turned into a sentence.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

/// The client for `key`, built by `build` the first time it is asked for.
pub fn cached(key: &str, build: impl FnOnce() -> reqwest::ClientBuilder) -> Result<reqwest::Client, String> {
    static CLIENTS: OnceLock<Mutex<HashMap<String, reqwest::Client>>> = OnceLock::new();
    let clients = CLIENTS.get_or_init(Default::default);
    if let Some(client) = clients.lock().ok().and_then(|map| map.get(key).cloned()) {
        return Ok(client);
    }
    let client = build().build().map_err(|e| e.to_string())?;
    if let Ok(mut map) = clients.lock() {
        map.entry(key.to_string()).or_insert_with(|| client.clone());
    }
    Ok(client)
}

/// The bottom of an error's `source()` chain.
///
/// Every client here wraps its real failure: reqwest's `Display` is "error sending request",
/// tonic's is "transport error", tungstenite's is "IO error". The sentence that says what
/// actually went wrong — certificate expired, connection refused, name not resolved — is at the
/// end of the chain, so that's what gets shown.
pub fn root_cause(err: &dyn std::error::Error) -> Option<String> {
    let mut deepest = None;
    let mut source = err.source();
    while let Some(current) = source {
        deepest = Some(current.to_string());
        source = current.source();
    }
    deepest
}

/// Rewrites the handful of transport failures users actually hit into a sentence that says what
/// to do about it, shared by every transport so HTTP, gRPC and WebSocket all explain an
/// unreachable host the same way.
///
/// Matching is on substrings of the OS/TLS-stack wording, which differs per platform for the same
/// underlying condition — hence several needles per case. Anything unrecognized returns `None` and
/// keeps its raw text: a message we can't diagnose is more useful in full than paraphrased badly.
pub fn explain_cause(host: &str, port: Option<u16>, cause: &str) -> Option<String> {
    let lower = cause.to_ascii_lowercase();
    let host = if host.is_empty() { "that host" } else { host };
    let matches = |needles: &[&str]| needles.iter().any(|n| lower.contains(n));

    // macOS: "nodename nor servname provided, or not known". Linux: "Name or service not known" /
    // "Temporary failure in name resolution". Windows: "No such host is known. (os error 11001)".
    if matches(&[
        "failed to lookup address information",
        "nodename nor servname",
        "name or service not known",
        "no such host is known",
        "temporary failure in name resolution",
        "dns error",
    ]) {
        return Some(format!(
            "couldn't resolve \"{host}\". Check the URL for a typo, or whether reaching this host needs a VPN or proxy."
        ));
    }

    if matches(&["connection refused"]) {
        let port = port.map(|p| format!(":{p}")).unwrap_or_default();
        return Some(format!(
            "nothing is accepting connections on {host}{port}. Is the server running, and on that port?"
        ));
    }

    if matches(&["connection reset", "connection aborted", "broken pipe"]) {
        return Some(format!("\"{host}\" closed the connection before replying."));
    }

    if matches(&["network is unreachable", "no route to host"]) {
        return Some(format!("no network route to \"{host}\". Check your connection or VPN."));
    }

    // TLS is the one case where the raw cause still earns its place — "expired" and "self-signed"
    // call for different responses from the user, and only the original says which it was.
    if matches(&["certificate", "tls", "ssl", "handshake"]) {
        return Some(format!(
            "the TLS connection to \"{host}\" was rejected: {cause}. If this host uses a self-signed \
             certificate, choose a CA file or a different SSL mode in the connection's settings."
        ));
    }

    None
}
