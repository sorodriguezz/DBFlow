//! Which engines are on this computer: the local model servers that answer, and the command-line
//! assistants installed. Asked for when the user opens the engine menu or the assistant's settings —
//! never at startup — and only ever of this machine's own loopback address.

use std::time::Duration;

use serde::Serialize;

use super::Provider;

/// Enough for a server on the same machine; one that is not running refuses at once.
const PROBE: Duration = Duration::from_millis(900);

/// The local servers that speak the OpenAI chat format, at the port each one uses by default.
const SERVERS: [(&str, u16); 5] =
    [("Ollama", 11434), ("LM Studio", 1234), ("llama.cpp", 8080), ("Jan", 1337), ("vLLM", 8000)];

const COMMANDS: [(&str, Provider); 3] =
    [("Claude Code", Provider::ClaudeCli), ("Codex", Provider::CodexCli), ("Antigravity", Provider::AgyCli)];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Found {
    pub provider: Provider,
    pub name: String,
    /// Where a server answers; empty for a command.
    pub base_url: String,
    /// What a server has loaded or downloaded; empty for a command, which has a default of its own.
    pub models: Vec<String>,
}

pub async fn detect() -> Vec<Found> {
    let client = reqwest::Client::builder().no_proxy().timeout(PROBE).build().unwrap_or_default();
    let servers = futures_util::future::join_all(
        SERVERS.map(|(name, port)| probe(&client, name, format!("http://127.0.0.1:{port}/v1"))),
    )
    .await;
    let commands = tokio::task::spawn_blocking(|| {
        let path = crate::tools::current_path(false);
        COMMANDS
            .into_iter()
            .filter(|(_, provider)| {
                provider.command().is_some_and(|command| crate::tools::which_in(&path, command).is_some())
            })
            .map(|(name, provider)| Found { provider, name: name.into(), base_url: String::new(), models: Vec::new() })
            .collect::<Vec<_>>()
    })
    .await
    .unwrap_or_default();
    servers.into_iter().flatten().chain(commands).collect()
}

/// `None` when nothing answers there, or what does isn't a model server: the ports are common ones.
async fn probe(client: &reqwest::Client, name: &str, base_url: String) -> Option<Found> {
    let response = client.get(format!("{base_url}/models")).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let models = served(&response.json().await.ok()?)?;
    Some(Found { provider: Provider::OpenaiCompatible, name: name.into(), base_url, models })
}

/// The models in what an OpenAI-style `/models` answers, in order. `None` when it is something else.
pub(super) fn served(body: &serde_json::Value) -> Option<Vec<String>> {
    let mut models: Vec<String> = body
        .get("data")?
        .as_array()?
        .iter()
        .filter_map(|model| model.get("id")?.as_str().map(str::to_string))
        // An embedding model can't hold a conversation.
        .filter(|id| !id.to_ascii_lowercase().contains("embed"))
        .collect();
    models.sort();
    Some(models)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn answering(body: &'static str) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/v1", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let _ = socket.read(&mut [0u8; 2048]).await;
            let _ = socket
                .write_all(
                    format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len())
                        .as_bytes(),
                )
                .await;
        });
        url
    }

    #[tokio::test]
    async fn a_model_server_is_told_from_whatever_else_uses_its_port() {
        let client = reqwest::Client::builder().no_proxy().timeout(PROBE).build().unwrap();
        let found = probe(
            &client,
            "Ollama",
            answering(r#"{"data":[{"id":"qwen:3b"},{"id":"nomic-embed-text"},{"id":"llama:8b"}]}"#).await,
        )
        .await
        .unwrap();
        assert_eq!(found.models, ["llama:8b", "qwen:3b"]);
        assert_eq!(probe(&client, "x", answering("<html>hello</html>").await).await, None);
        assert_eq!(probe(&client, "x", "http://127.0.0.1:1/v1".into()).await, None);
    }
}
