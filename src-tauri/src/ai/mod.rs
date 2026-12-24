//! The AI providers the database assistant can use, and the runs in flight.
//!
//! Off until the user picks one. Four kinds: a small model this app downloads and runs itself
//! ([`own_model`]), a server that speaks the OpenAI chat format — Ollama, LM Studio and llama.cpp run
//! one locally, so nothing leaves the computer either —, a command-line
//! assistant already signed in on this machine (Claude Code, Codex, Antigravity), and Claude through
//! Anthropic's API (key in the credential store). All get the same text and answer with text.

mod assist;
mod cli;
mod detect;
pub mod own_model;

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anthropic::types::beta::messages::{BetaFallbacksParam, BetaMessageParam, MessageCreateParams};
use anthropic::types::messages::StopReason;
use anthropic::types::models::ModelListParams;
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;

pub use assist::*;
pub use detect::{detect, Found};

pub const SETTING: &str = "ai_config";
/// The credential-store entry for a provider's key.
pub fn key_name(provider: &str) -> String {
    format!("ai-key:{provider}")
}

const TIMEOUT: Duration = Duration::from_secs(180);
pub const CANCELLED: &str = "ai-cancelled";
const MAX_TOKENS: i64 = 16_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    #[default]
    Off,
    /// Claude through Anthropic's API.
    Anthropic,
    /// `claude -p`, with the sign-in that CLI already has.
    ClaudeCli,
    /// `codex exec`, likewise.
    CodexCli,
    /// `agy`, likewise. Google's Gemini CLI became this one, so a configuration saved for it still opens.
    #[serde(alias = "gemini_cli")]
    AgyCli,
    /// `POST {base_url}/chat/completions`: Ollama, LM Studio, or a hosted service.
    OpenaiCompatible,
    /// A model downloaded from here and run by this app. Its id is the configuration's model.
    Own,
}

impl Provider {
    /// The command a command-line provider runs, or `None` for the ones reached over HTTP.
    pub fn command(self) -> Option<&'static str> {
        match self {
            Provider::ClaudeCli => Some("claude"),
            Provider::CodexCli => Some("codex"),
            Provider::AgyCli => Some("agy"),
            Provider::Off | Provider::Anthropic | Provider::OpenaiCompatible | Provider::Own => None,
        }
    }

    /// Whether it may need a key of the user's.
    pub fn takes_key(self) -> bool {
        matches!(self, Provider::Anthropic | Provider::OpenaiCompatible)
    }
}

/// What Settings stores. Never the key: that is in the credential store.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub provider: Provider,
    pub model: String,
    pub base_url: String,
}

impl Config {
    /// What was saved, as this version reads it: a model picked for the Gemini CLI is not one of its
    /// successor's, which answers with its own default until another is chosen.
    pub fn parse(text: &str) -> Option<Self> {
        let mut config: Self = serde_json::from_str(text).ok()?;
        if text.contains("\"gemini_cli\"") {
            config.model.clear();
        }
        Some(config)
    }

    fn server(&self) -> &str {
        match self.base_url.trim().trim_end_matches('/') {
            "" => "http://127.0.0.1:11434/v1",
            base => base,
        }
    }
}

/// A model that can be chosen: what it is asked for by, and what it is called.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Model {
    pub id: String,
    pub name: String,
}

/// The models a provider says it has. Asked when its list is opened, and of nobody else.
pub async fn models(config: &Config, key: Option<String>) -> Result<Vec<Model>, String> {
    match config.provider {
        Provider::Off => Ok(Vec::new()),
        Provider::Own => Ok(own_model::here()),
        Provider::ClaudeCli | Provider::CodexCli | Provider::AgyCli => cli::models(config.provider).await,
        Provider::Anthropic => {
            let key = key.filter(|key| !key.is_empty()).ok_or("ai-off:There is no Anthropic API key saved.")?;
            let client = anthropic_client(config, key)?;
            let page = client.models().list(ModelListParams::new()).await.map_err(|e| e.to_string())?;
            Ok(page.into_iter().map(|model| Model { id: model.id, name: model.display_name }).collect())
        }
        Provider::OpenaiCompatible => {
            let base = config.server();
            let client =
                crate::net::cached("ai-models", || reqwest::Client::builder().timeout(Duration::from_secs(20)))?;
            let mut request = client.get(format!("{base}/models"));
            if let Some(key) = key.as_deref().filter(|key| !key.is_empty()) {
                request = request.bearer_auth(key);
            }
            let response = request.send().await.map_err(|e| unreachable(base, &e))?;
            let status = response.status();
            if !status.is_success() {
                return Err(format!("{base} answered {status}."));
            }
            let body: serde_json::Value = response.json().await.unwrap_or_default();
            let ids = detect::served(&body).ok_or_else(|| format!("{base} did not say which models it has."))?;
            Ok(ids.into_iter().map(|id| Model { name: id.clone(), id }).collect())
        }
    }
}

fn anthropic_client(config: &Config, key: String) -> Result<anthropic::Client, String> {
    let mut builder = anthropic::Client::builder().api_key(key);
    if !config.base_url.trim().is_empty() {
        builder = builder.base_url(config.base_url.trim());
    }
    builder.build().map_err(|e| e.to_string())
}

fn unreachable(base: &str, error: &reqwest::Error) -> String {
    let why = crate::net::root_cause(error).unwrap_or_else(|| error.to_string());
    format!("Couldn't reach the model server at {base}: {why}")
}

pub struct Engine {
    config: Config,
    key: Option<String>,
}

impl Engine {
    pub fn new(config: Config, key: Option<String>) -> Result<Self, String> {
        match config.provider {
            Provider::Off => Err("ai-off:The AI assistant is off. Choose a provider in Settings › AI.".into()),
            Provider::Anthropic if key.as_deref().unwrap_or("").is_empty() => {
                Err("ai-off:There is no Anthropic API key saved. Add one in Settings › AI.".into())
            }
            Provider::OpenaiCompatible if config.model.trim().is_empty() => {
                Err("ai-off:Choose which model to use in Settings › AI.".into())
            }
            Provider::Own if !own_model::ready(&config.model) => {
                Err("ai-off:That model is not on this computer. Download it in Settings › AI.".into())
            }
            _ => Ok(Self { config, key }),
        }
    }

    /// How much of a schema it can be given.
    pub fn schema_chars(&self) -> usize {
        if self.config.provider == Provider::Own {
            own_model::SCHEMA_CHARS
        } else {
            MAX_DB_SCHEMA_CHARS
        }
    }

    /// How many earlier turns of a conversation.
    fn history_turns(&self) -> usize {
        if self.config.provider == Provider::Own {
            own_model::HISTORY_TURNS
        } else {
            MAX_DB_HISTORY_TURNS
        }
    }

    pub async fn ask(&self, system: &str, input: &str) -> Result<String, String> {
        let call = async {
            match self.config.provider {
                Provider::Off => Err("The AI assistant is off.".to_string()),
                Provider::Anthropic => self.anthropic(system, input).await,
                Provider::ClaudeCli | Provider::CodexCli | Provider::AgyCli => {
                    cli::ask(self.config.provider, &self.config.model, system, input).await
                }
                Provider::OpenaiCompatible => {
                    self.openai_compatible(self.config.server(), self.key.as_deref(), system, input).await
                }
                Provider::Own => {
                    let turn = own_model::turn(&self.config.model).await?;
                    self.openai_compatible(&turn.base_url, Some(&turn.key), system, input).await
                }
            }
        };
        tokio::time::timeout(TIMEOUT, call)
            .await
            .map_err(|_| format!("The model didn't answer within {} seconds.", TIMEOUT.as_secs()))?
    }

    async fn anthropic(&self, system: &str, input: &str) -> Result<String, String> {
        let client = anthropic_client(&self.config, self.key.clone().unwrap_or_default())?;
        let model = match self.config.model.trim() {
            "" => "claude-opus-5-6",
            model => model,
        };
        // `fallbacks` lets the service answer with another model when a safety classifier declines.
        let params = MessageCreateParams::new(model, [BetaMessageParam::user(input)], MAX_TOKENS)
            .system(system)
            .add_beta("server-side-fallback-2026-07-01")
            .fallbacks(BetaFallbacksParam::Default);
        let message = client.beta().messages().create(params).await.map_err(|e| e.to_string())?;
        match message.stop_reason {
            Some(ref reason) if reason.as_str() == StopReason::Refusal.as_str() => {
                Err("The model declined to answer this request.".to_string())
            }
            Some(ref reason) if reason.as_str() == StopReason::MaxTokens.as_str() && message.text().is_empty() => {
                Err("The answer was cut off before it started. Ask something narrower.".to_string())
            }
            _ => Ok(message.text()),
        }
    }

    async fn openai_compatible(
        &self,
        base: &str,
        key: Option<&str>,
        system: &str,
        input: &str,
    ) -> Result<String, String> {
        let own = self.config.provider == Provider::Own;
        let mut body = serde_json::json!({
            "model": self.config.model.trim(),
            "stream": false,
            "messages": [
                { "role": "system", "content": system },
                { "role": "user", "content": input },
            ],
        });
        let client = if own {
            body["max_tokens"] = own_model::MAX_ANSWER.into();
            // Straight to it: a proxy has nothing to do on this computer's own address.
            crate::net::cached("ai-own", || reqwest::Client::builder().no_proxy().timeout(TIMEOUT))?
        } else {
            crate::net::cached("ai", || reqwest::Client::builder().timeout(TIMEOUT))?
        };
        let mut request = client.post(format!("{base}/chat/completions")).json(&body);
        if let Some(key) = key.filter(|key| !key.is_empty()) {
            request = request.bearer_auth(key);
        }
        let response = request.send().await.map_err(|e| unreachable(base, &e))?;
        let status = response.status();
        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("{base} answered {status} with something that isn't JSON: {e}"))?;
        if !status.is_success() {
            let why = body
                .pointer("/error/message")
                .or_else(|| body.get("error"))
                .map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string()));
            if own && why.as_deref().is_some_and(|why| why.contains("context")) {
                return Err("This is too long for a model of this size. Pick a schema, or ask a larger one.".into());
            }
            return Err(format!("{base} answered {status}: {}", why.unwrap_or_default()));
        }
        body.pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .map(strip_reasoning)
            .ok_or_else(|| "The model server's answer had no text in it.".to_string())
    }
}

/// Local reasoning models put their chain of thought in the text, between `<think>` tags.
fn strip_reasoning(text: &str) -> String {
    match (text.find("<think>"), text.find("</think>")) {
        (Some(start), Some(end)) if start < end => {
            format!("{}{}", &text[..start], &text[end + "</think>".len()..]).trim().to_string()
        }
        _ => text.trim().to_string(),
    }
}

fn runs() -> &'static Mutex<HashMap<String, oneshot::Sender<()>>> {
    static RUNS: OnceLock<Mutex<HashMap<String, oneshot::Sender<()>>>> = OnceLock::new();
    RUNS.get_or_init(Default::default)
}

/// Runs `work` so that [`cancel`] can drop it — which closes the request, or kills the CLI.
pub async fn cancellable<T>(
    run_id: Option<String>,
    work: impl Future<Output = Result<T, String>>,
) -> Result<T, String> {
    let Some(id) = run_id.filter(|id| !id.is_empty()) else { return work.await };
    let (tx, rx) = oneshot::channel();
    runs().lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), tx);
    let outcome = tokio::select! {
        biased;
        _ = rx => Err(CANCELLED.to_string()),
        done = work => done,
    };
    runs().lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    outcome
}

pub fn cancel(run_id: &str) {
    if let Some(tx) = runs().lock().unwrap_or_else(|e| e.into_inner()).remove(run_id) {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A one-request HTTP server: answers `body` and hands back what it was sent.
    async fn server(body: &'static str, delay: Duration) -> (String, tokio::task::JoinHandle<String>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/v1", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut seen = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                let n = socket.read(&mut chunk).await.unwrap();
                seen.extend_from_slice(&chunk[..n]);
                let text = String::from_utf8_lossy(&seen).to_string();
                if let Some((head, rest)) = text.split_once("\r\n\r\n") {
                    let length: usize = head
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase().strip_prefix("content-length: ").and_then(|n| n.trim().parse().ok())
                        })
                        .unwrap_or(0);
                    if rest.len() >= length {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            tokio::time::sleep(delay).await;
            let _ = socket.write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).as_bytes()).await;
            String::from_utf8_lossy(&seen).to_string()
        });
        (url, task)
    }

    fn local(url: &str) -> Engine {
        Engine::new(Config { provider: Provider::OpenaiCompatible, model: "test".into(), base_url: url.into() }, None)
            .unwrap()
    }

    #[tokio::test]
    async fn a_local_model_gets_the_schema_and_its_statement_is_offered() {
        let (url, sent) = server(
            r#"{"choices":[{"message":{"content":"<think>hm</think>Listo:\n```sql\nSELECT id FROM t\n```"}}]}"#,
            Duration::ZERO,
        )
        .await;
        let answer = db_assistant(
            &local(&url),
            "sql",
            DbAssistantContext {
                dialect: "SQLite 3",
                scope: "main",
                schema: "TABLA t\n  id",
                editor: "",
                outcome: "",
                history: &[],
                question: "¿qué hay?",
            },
        )
        .await
        .unwrap();
        assert_eq!(answer.query.as_deref(), Some("SELECT id FROM t"));
        assert!(!answer.answer.contains("think"));
        assert!(sent.await.unwrap().contains("TABLA t"));
    }

    #[tokio::test]
    async fn a_cancelled_question_stops_waiting() {
        let (url, _) = server("{}", Duration::from_secs(30)).await;
        let engine = local(&url);
        let asked = tokio::spawn(async move { cancellable(Some("r1".into()), engine.ask("s", "q")).await });
        tokio::time::sleep(Duration::from_millis(150)).await;
        cancel("r1");
        let outcome = tokio::time::timeout(Duration::from_secs(2), asked).await.unwrap().unwrap();
        assert_eq!(outcome.unwrap_err(), CANCELLED);
    }

    #[tokio::test]
    async fn a_server_is_asked_which_models_it_has() {
        let (url, sent) = server(r#"{"data":[{"id":"b"},{"id":"text-embed"},{"id":"a"}]}"#, Duration::ZERO).await;
        let config = Config { provider: Provider::OpenaiCompatible, base_url: url, ..Default::default() };
        let all = models(&config, Some("k1".into())).await.unwrap();
        assert_eq!(all.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        let sent = sent.await.unwrap();
        assert!(sent.starts_with("GET /v1/models") && sent.contains("Bearer k1"), "{sent}");
    }

    #[test]
    fn a_choice_of_gemini_cli_is_now_antigravity() {
        let config = Config::parse(r#"{"provider":"gemini_cli","model":"old","base_url":""}"#).unwrap();
        assert_eq!((config.provider, config.model.as_str()), (Provider::AgyCli, ""));
        let config = Config::parse(r#"{"provider":"agy_cli","model":"m","base_url":""}"#).unwrap();
        assert_eq!((config.provider, config.model.as_str()), (Provider::AgyCli, "m"));
    }

    #[test]
    fn a_model_that_is_not_here_is_asked_for_before_anything_is_sent() {
        let config = Config::parse(r#"{"provider":"own","model":"qwen-of-nobody","base_url":""}"#).unwrap();
        assert_eq!(config.provider, Provider::Own);
        assert!(Engine::new(config, None).err().unwrap().starts_with("ai-off:"));
    }

    #[test]
    fn it_is_off_until_it_is_configured() {
        assert!(Engine::new(Config::default(), None).err().unwrap().starts_with("ai-off:"));
        assert!(Engine::new(Config { provider: Provider::Anthropic, ..Default::default() }, None).is_err());
    }
}
