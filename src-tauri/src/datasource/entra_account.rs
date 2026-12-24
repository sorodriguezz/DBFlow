//! Signing in to Microsoft Entra ID as a person, from this app and with nothing else installed.
//!
//! The browser does the signing in — so MFA, conditional access, passkeys and whatever else the
//! directory asks for happen in Microsoft's own page — and hands back a code on this computer's loopback
//! address (OAuth 2.0 authorization code with PKCE, RFC 8252). What is kept is the refresh token, in the
//! system's credential store; the password is never seen here.
//!
//! An account that needs no second step can also sign in with the password typed in the connection
//! ([`with_password`]), without a page.
//!
//! # As which application
//!
//! A token is always asked for *by* an application registered with Microsoft. A connection can name its
//! organization's own ([`DbConnectionConfig::entra_client_id`]), and a build can carry one
//! (`DBFLOW_ENTRA_CLIENT_ID`). Without either it is [`DEFAULT_CLIENT`], the public one Microsoft's own
//! Azure Identity libraries default to when a program has none: the same application whose tokens `az`
//! was handing over before. Microsoft's page therefore says «Microsoft Azure CLI», and a directory that
//! blocks that one needs an application of its own — the form says so.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

use super::entra::{claims, token_expiry};
use crate::secrets;

const DEFAULT_CLIENT: &str = match option_env!("DBFLOW_ENTRA_CLIENT_ID") {
    Some(id) if !id.is_empty() => id,
    _ => "04b07795-8ddb-461a-bbee-02f9e1bf7b46",
};
const AUTHORITY: &str = "https://login.microsoftonline.com";
/// Whichever directory the account that signs in belongs to.
const ANY_DIRECTORY: &str = "organizations";
/// How long somebody gets to sign in: a phone may have to be found.
const PATIENCE: Duration = Duration::from_secs(300);
/// A token this close to its end is as good as over.
const MARGIN: i64 = 300;
const ACCOUNTS: &str = "entra-accounts";
pub const CANCELLED: &str = "The sign-in was cancelled.";

/// Someone signed in here. What proves it is in the credential store, not in this.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Account {
    /// `ana@contoso.example`: how it is shown, and how a connection names it.
    pub username: String,
    /// The directory it belongs to.
    pub tenant: String,
    pub client_id: String,
}

/// A directory and an application, with what a connection leaves empty filled in.
#[derive(Clone)]
struct Realm {
    authority: String,
    tenant: String,
    client: String,
}

impl Realm {
    fn new(tenant: &str, client: &str) -> Result<Self, String> {
        let plain = |text: &str| text.chars().all(|c| c.is_ascii_alphanumeric() || "-.".contains(c));
        let (tenant, client) = (tenant.trim(), client_or_default(client));
        // The first goes into an address.
        if !plain(tenant) {
            return Err(format!("\"{tenant}\" is not a directory (tenant) ID or domain."));
        }
        if !plain(client) {
            return Err(format!("\"{client}\" is not an application (client) ID."));
        }
        let tenant = if tenant.is_empty() { ANY_DIRECTORY } else { tenant };
        Ok(Self { authority: AUTHORITY.into(), tenant: tenant.into(), client: client.into() })
    }

    fn endpoint(&self, what: &str) -> String {
        format!("{}/{}/oauth2/v2.0/{what}", self.authority, self.tenant)
    }
}

fn client_or_default(client: &str) -> &str {
    match client.trim() {
        "" => DEFAULT_CLIENT,
        own => own,
    }
}

// ---------------------------------------------------------------------------
// Who is signed in
// ---------------------------------------------------------------------------

fn token_key(client: &str, username: &str) -> String {
    format!("entra-token:{client}:{}", username.to_lowercase())
}

fn stored() -> Result<Vec<Account>, String> {
    Ok(secrets::get_long(ACCOUNTS)?.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default())
}

/// The accounts signed in with an application, the last one first.
pub fn accounts(client: &str) -> Result<Vec<Account>, String> {
    let client = client_or_default(client);
    Ok(stored()?.into_iter().filter(|account| account.client_id == client).collect())
}

fn is(account: &Account, client: &str, username: &str) -> bool {
    account.client_id == client && account.username.eq_ignore_ascii_case(username.trim())
}

/// Whether it was saved, or lasts only until the app closes because the credential store can't be used.
fn keep(account: &Account, refresh: &str) -> bool {
    let mut all = stored().unwrap_or_default();
    all.retain(|other| !is(other, &account.client_id, &account.username));
    all.insert(0, account.clone());
    let list = serde_json::to_string(&all).unwrap_or_default();
    let key = token_key(&account.client_id, &account.username);
    let saved = secrets::set_long(&key, refresh).and_then(|()| secrets::set_long(ACCOUNTS, &list));
    if saved.is_err() {
        secrets::set_session_long(&key, refresh);
        secrets::set_session_long(ACCOUNTS, &list);
    }
    saved.is_ok()
}

/// Forgets an account and what it was let in with. The browser keeps its own session.
pub fn sign_out(client: &str, username: &str) -> Result<(), String> {
    let client = client_or_default(client);
    let mut all = stored()?;
    all.retain(|account| !is(account, client, username));
    secrets::delete_long(&token_key(client, username))?;
    secrets::set_long(ACCOUNTS, &serde_json::to_string(&all).unwrap_or_default())?;
    let username = username.trim().to_lowercase();
    fresh().retain(|(held_client, held_user, _, _), _| held_client != client || *held_user != username);
    Ok(())
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/// Tokens still good, by application, account, directory and resource.
type Fresh = HashMap<(String, String, String, String), String>;

fn fresh() -> std::sync::MutexGuard<'static, Fresh> {
    static TOKENS: OnceLock<Mutex<Fresh>> = OnceLock::new();
    TOKENS.get_or_init(Default::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn is_good(token: &str) -> bool {
    token_expiry(token).is_some_and(|expiry| expiry - chrono::Utc::now().timestamp() > MARGIN)
}

/// A token for `resource` as an account that signed in before. Never opens a browser: it is also what an
/// open session renews itself with, when nobody is looking.
pub async fn token(tenant: &str, client: &str, username: &str, resource: &str) -> Result<String, String> {
    let realm = Realm::new(tenant, client)?;
    token_from(&realm, username, resource).await
}

async fn token_from(realm: &Realm, username: &str, resource: &str) -> Result<String, String> {
    if username.trim().is_empty() {
        return Err("Sign in to Microsoft first: this connection has no account chosen.".into());
    }
    // One at a time: each renewal replaces the refresh token the next one needs.
    static TURN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _turn = TURN.lock().await;

    let account = stored()?.into_iter().find(|account| is(account, &realm.client, username));
    let refresh = secrets::get_long(&token_key(&realm.client, username.trim()))?;
    let (Some(account), Some(refresh)) = (account, refresh) else {
        return Err(format!("Sign in to Microsoft as {} first: it has no session on this computer.", username.trim()));
    };
    // Its own directory, unless the connection is to a server in one it is a guest of.
    let mut realm = realm.clone();
    if realm.tenant == ANY_DIRECTORY {
        realm.tenant = account.tenant.clone();
    }
    let key = (realm.client.clone(), account.username.to_lowercase(), realm.tenant.clone(), resource.to_string());
    if let Some(token) = fresh().get(&key).filter(|token| is_good(token)) {
        return Ok(token.clone());
    }
    let answer = ask(
        &realm,
        &[
            ("grant_type", "refresh_token"),
            ("client_id", &realm.client),
            ("refresh_token", &refresh),
            ("scope", &scope(resource)),
        ],
    )
    .await
    .map_err(|refused| match refused.code.as_str() {
        "invalid_grant" | "interaction_required" | "login_required" | "consent_required" => {
            format!("Sign in to Microsoft again as {}: the session is over. {}", account.username, refused.why)
        }
        _ => refused.why,
    })?;
    if let Some(next) = answer.refresh_token.filter(|next| *next != refresh) {
        keep(&account, &next);
    }
    fresh().insert(key, answer.access_token.clone());
    Ok(answer.access_token)
}

// ---------------------------------------------------------------------------
// With a password
// ---------------------------------------------------------------------------

/// What Microsoft answers when the password was right, or was not even looked at, but its rules for the
/// account want more than that: a second step, or a device or place it trusts.
const MORE_THAN_A_PASSWORD: [u64; 8] = [50072, 50074, 50076, 50079, 50158, 53000, 53001, 53003];
/// No such account, or not its password.
const NOT_THEM: [u64; 3] = [50034, 50056, 50126];

/// A token for `resource` with the account and the password themselves: nothing opens and nothing is kept
/// but the token, until it runs out or the app closes.
pub async fn with_password(
    tenant: &str,
    client: &str,
    username: &str,
    password: &str,
    resource: &str,
) -> Result<String, String> {
    with_password_at(&Realm::new(tenant, client)?, username.trim(), password, resource).await
}

async fn with_password_at(realm: &Realm, username: &str, password: &str, resource: &str) -> Result<String, String> {
    if username.is_empty() {
        return Err("Enter the Microsoft account in the user field, such as name@company.com.".into());
    }
    if password.is_empty() {
        return Err("A password is required for this Microsoft account.".into());
    }
    // With the password in it, so that a wrong one is never answered with what the right one got.
    let proof = Sha256::digest(format!("{}\n{password}", username.to_lowercase()).as_bytes());
    let who = format!("password:{}", base64::engine::general_purpose::STANDARD.encode(proof));
    let key = (realm.client.clone(), who, realm.tenant.clone(), resource.to_string());
    if let Some(token) = fresh().get(&key).filter(|token| is_good(token)) {
        return Ok(token.clone());
    }
    let answer = ask(
        realm,
        &[
            ("grant_type", "password"),
            ("client_id", &realm.client),
            ("username", username),
            ("password", password),
            ("scope", &format!("{resource}/.default")),
        ],
    )
    .await;
    let refused = match answer {
        Ok(answer) => {
            fresh().insert(key, answer.access_token.clone());
            return Ok(answer.access_token);
        }
        Err(refused) => refused,
    };
    let any = |known: &[u64]| refused.numbers.iter().any(|number| known.contains(number));
    if refused.code == "interaction_required" || any(&MORE_THAN_A_PASSWORD) {
        return Err(format!("This Microsoft account needs more than a password (MFA). {}", refused.why));
    }
    if any(&NOT_THEM) {
        // One whose passwords its organization keeps to itself gets the same answer.
        if signs_in_elsewhere(realm, username).await {
            return Err(format!(
                "This Microsoft account needs more than a password: it signs in on its organization's own page. {}",
                refused.why
            ));
        }
        return Err(format!("Invalid username or password for this Microsoft account. {}", refused.why));
    }
    Err(refused.why)
}

/// Whether the account's organization checks its passwords itself instead of leaving it to Microsoft.
async fn signs_in_elsewhere(realm: &Realm, username: &str) -> bool {
    let Ok(client) = crate::net::cached("entra", || reqwest::Client::builder().timeout(Duration::from_secs(30))) else {
        return false;
    };
    let Ok(mut address) = url::Url::parse(&format!("{}/common/UserRealm/", realm.authority)) else { return false };
    if let Ok(mut path) = address.path_segments_mut() {
        path.pop_if_empty().push(username);
    }
    address.set_query(Some("api-version=1.0"));
    let Ok(response) = client.get(address).send().await else { return false };
    let said: serde_json::Value = response.json().await.unwrap_or_default();
    said["account_type"].as_str().is_some_and(|kind| kind.eq_ignore_ascii_case("federated"))
}

fn scope(resource: &str) -> String {
    format!("{resource}/.default openid profile offline_access")
}

#[derive(Deserialize)]
struct Answer {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
}

struct Refused {
    code: String,
    /// The numbers of its `AADSTS…` errors.
    numbers: Vec<u64>,
    why: String,
}

async fn ask(realm: &Realm, form: &[(&str, &str)]) -> Result<Answer, Refused> {
    let plain = |why: String| Refused { code: String::new(), numbers: Vec::new(), why };
    let client =
        crate::net::cached("entra", || reqwest::Client::builder().timeout(Duration::from_secs(30))).map_err(plain)?;
    let response = client.post(realm.endpoint("token")).form(form).send().await.map_err(|e| {
        let why = crate::net::root_cause(&e).unwrap_or_else(|| e.to_string());
        plain(format!("Couldn't reach Microsoft Entra ID: {why}"))
    })?;
    let status = response.status();
    let body: serde_json::Value = response.json().await.unwrap_or_default();
    if status.is_success() {
        return serde_json::from_value(body)
            .map_err(|e| plain(format!("Microsoft Entra ID's answer wasn't the one expected: {e}")));
    }
    let text = |name: &str| body[name].as_str().unwrap_or_default().to_string();
    let described = text("error_description");
    let first = described.lines().next().unwrap_or_default();
    let why = if first.is_empty() {
        format!("Microsoft Entra ID refused the sign-in ({status}).")
    } else {
        format!("Microsoft Entra ID refused the sign-in: {first}")
    };
    let numbers = body["error_codes"].as_array().map(|all| all.iter().filter_map(|one| one.as_u64()).collect());
    Err(Refused { code: text("error"), numbers: numbers.unwrap_or_default(), why })
}

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct SignedIn {
    pub account: Account,
    /// `false` when the credential store couldn't be used and it lasts until the app closes.
    pub saved: bool,
}

/// The one under way: starting another, or cancelling, ends it.
fn under_way() -> std::sync::MutexGuard<'static, Option<oneshot::Sender<()>>> {
    static WAITING: Mutex<Option<oneshot::Sender<()>>> = Mutex::new(None);
    WAITING.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn cancel() {
    under_way().take();
}

/// Opens Microsoft's page in the browser and waits for whoever signs in there.
pub async fn sign_in(tenant: &str, client: &str, resource: &str) -> Result<SignedIn, String> {
    let realm = Realm::new(tenant, client)?;
    let (stop, stopped) = oneshot::channel();
    *under_way() = Some(stop);
    let work = sign_in_with(&realm, resource, |address| {
        open::that_detached(address).map_err(|e| format!("Couldn't open the browser: {e}"))
    });
    tokio::select! {
        // Dropped or replaced: either way nobody is waiting for this one.
        _ = stopped => Err(CANCELLED.into()),
        done = tokio::time::timeout(PATIENCE, work) => {
            done.unwrap_or_else(|_| Err("Nobody signed in within 5 minutes.".into()))
        }
    }
}

fn random() -> String {
    let bytes: [u8; 32] = rand::random();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

async fn sign_in_with(
    realm: &Realm,
    resource: &str,
    browse: impl FnOnce(&str) -> Result<(), String>,
) -> Result<SignedIn, String> {
    let nowhere = |e: std::io::Error| format!("Couldn't wait for the browser's answer on this computer: {e}");
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(nowhere)?;
    let port = listener.local_addr().map_err(nowhere)?.port();
    // «localhost» is the other one for some browsers.
    let other = TcpListener::bind(("::1", port)).await.ok();
    let redirect = format!("http://localhost:{port}");
    let (state, verifier) = (random(), random());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let address = url::Url::parse_with_params(
        &realm.endpoint("authorize"),
        [
            ("client_id", realm.client.as_str()),
            ("response_type", "code"),
            ("response_mode", "query"),
            ("redirect_uri", &redirect),
            ("scope", &scope(resource)),
            ("state", &state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("prompt", "select_account"),
        ],
    )
    .map_err(|e| e.to_string())?;
    browse(address.as_str())?;

    let code = loop {
        let accepted = match &other {
            Some(other) => tokio::select! { one = listener.accept() => one, one = other.accept() => one },
            None => listener.accept().await,
        };
        let Ok((mut socket, _)) = accepted else { continue };
        // One that connects and says nothing must not keep the real answer waiting.
        let Ok(Some(answer)) = tokio::time::timeout(Duration::from_secs(5), heard(&mut socket, &state)).await else {
            continue;
        };
        break answer?;
    };
    let answer = ask(
        realm,
        &[
            ("grant_type", "authorization_code"),
            ("client_id", &realm.client),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("code_verifier", &verifier),
            ("scope", &scope(resource)),
        ],
    )
    .await
    .map_err(|refused| refused.why)?;
    let who = answer.id_token.as_deref().and_then(claims).unwrap_or_default();
    let said = |name: &str| who[name].as_str().filter(|text| !text.is_empty()).map(str::to_string);
    let username = said("preferred_username").or_else(|| said("email")).or_else(|| said("oid"));
    let (Some(username), Some(tenant), Some(refresh)) = (username, said("tid"), answer.refresh_token) else {
        return Err("Microsoft Entra ID signed in without saying who, or without a session to keep.".into());
    };
    let account = Account { username, tenant, client_id: realm.client.clone() };
    let saved = keep(&account, &refresh);
    Ok(SignedIn { account, saved })
}

/// What one request to the loopback address brings: the code, why there is none, or `None` when it isn't
/// the answer to this sign-in.
async fn heard(socket: &mut TcpStream, state: &str) -> Option<Result<String, String>> {
    let mut seen = Vec::new();
    let mut chunk = [0u8; 4096];
    while !seen.windows(4).any(|end| end == b"\r\n\r\n") && seen.len() < 32 * 1024 {
        match socket.read(&mut chunk).await {
            Ok(n @ 1..) => seen.extend_from_slice(&chunk[..n]),
            _ => break,
        }
    }
    let text = String::from_utf8_lossy(&seen);
    let path = text.strip_prefix("GET ").and_then(|rest| rest.split_whitespace().next()).unwrap_or_default();
    let query: HashMap<String, String> = url::Url::parse("http://localhost")
        .and_then(|base| base.join(path))
        .map(|address| address.query_pairs().into_owned().collect())
        .unwrap_or_default();
    // Without this sign-in's own state it is somebody else's request.
    if query.get("state").map(String::as_str) != Some(state) {
        let _ = socket.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").await;
        return None;
    }
    let outcome = match query.get("code") {
        Some(code) => Ok(code.clone()),
        None if query.get("error").map(String::as_str) == Some("access_denied") => Err(CANCELLED.to_string()),
        None => {
            let why = query.get("error_description").or_else(|| query.get("error")).cloned().unwrap_or_default();
            Err(format!("Microsoft Entra ID refused the sign-in: {}", why.lines().next().unwrap_or_default()))
        }
    };
    let (es, en) = match outcome {
        Ok(_) => ("Listo. Ya puedes volver a DBFlow.", "Done. You can go back to DBFlow."),
        Err(_) => ("No se inició sesión. Vuelve a DBFlow.", "Not signed in. Go back to DBFlow."),
    };
    let page = format!(
        "<!doctype html><meta charset=utf-8><title>DBFlow</title><style>body{{font:16px system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;color-scheme:light dark}}p{{margin:4px}}small{{opacity:.6}}</style><p>{es}</p><small lang=en>{en}</small>"
    );
    let head = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: text/html; charset=utf-8\r\ncache-control: no-store\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
        page.len()
    );
    let _ = socket.write_all(format!("{head}{page}").as_bytes()).await;
    let _ = socket.shutdown().await;
    Some(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jwt(claims: serde_json::Value) -> String {
        let encode = |text: String| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(text);
        format!("{}.{}.x", encode("{}".into()), encode(claims.to_string()))
    }

    /// Stands in for Microsoft: answers each request with the next of `answers` and gives back what it got.
    async fn directory(answers: Vec<(u16, serde_json::Value)>) -> (String, tokio::task::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            let mut got = Vec::new();
            for (status, body) in answers {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut seen = String::new();
                let mut chunk = [0u8; 8192];
                loop {
                    let n = socket.read(&mut chunk).await.unwrap();
                    seen.push_str(&String::from_utf8_lossy(&chunk[..n]));
                    let Some((head, rest)) = seen.split_once("\r\n\r\n") else { continue };
                    let length = head
                        .lines()
                        .find_map(|line| line.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok())
                        .unwrap_or(0usize);
                    if rest.len() >= length {
                        break;
                    }
                }
                let body = body.to_string();
                let _ = socket
                    .write_all(
                        format!(
                            "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await;
                got.push(seen);
            }
            got
        });
        (address, task)
    }

    async fn visit(address: String) -> String {
        let url = url::Url::parse(&address).unwrap();
        let mut socket = TcpStream::connect(("127.0.0.1", url.port().unwrap())).await.unwrap();
        let ask = format!("GET {}?{} HTTP/1.1\r\nhost: x\r\n\r\n", url.path(), url.query().unwrap_or_default());
        socket.write_all(ask.as_bytes()).await.unwrap();
        let mut said = String::new();
        let _ = socket.read_to_string(&mut said).await;
        said
    }

    /// The whole of it against a stand-in: the page asked for, the code brought back, the session kept,
    /// a token renewed with it, and the account forgotten.
    #[tokio::test]
    #[allow(clippy::await_holding_lock)] // One thread, and the point is that no other test runs meanwhile.
    async fn signs_in_keeps_the_session_and_renews_it() {
        let _order = secrets::tests::serially();
        let soon = chrono::Utc::now().timestamp() + 3600;
        let id = jwt(serde_json::json!({ "preferred_username": "Ana@contoso.example", "tid": "t-1" }));
        let long = "r".repeat(3000);
        let access = jwt(serde_json::json!({ "exp": soon }));
        let (authority, asked) = directory(vec![
            (200, serde_json::json!({ "access_token": "a", "refresh_token": long, "id_token": id })),
            (200, serde_json::json!({ "access_token": access, "refresh_token": "r2" })),
            (
                400,
                serde_json::json!({ "error": "invalid_grant", "error_description": "AADSTS70043: expired.\r\nTrace" }),
            ),
        ])
        .await;
        let realm = Realm { authority, tenant: ANY_DIRECTORY.into(), client: "app-test".into() };
        let resource = super::super::entra::SQL_RESOURCE;

        let signed = sign_in_with(&realm, resource, |address| {
            let page = url::Url::parse(address).unwrap();
            let said: HashMap<String, String> = page.query_pairs().into_owned().collect();
            assert!(page.path().starts_with("/organizations/") && said["code_challenge_method"] == "S256");
            assert!(said["scope"].starts_with("https://database.windows.net/.default "));
            let back = said["redirect_uri"].clone();
            let state = said["state"].clone();
            tokio::spawn(async move {
                assert!(visit(format!("{back}/?code=stolen&state=other")).await.starts_with("HTTP/1.1 404"));
                assert!(visit(format!("{back}/?code=c1&state={state}")).await.contains("volver a DBFlow"));
            });
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(signed.account.username, "Ana@contoso.example");
        assert_eq!(accounts("app-test").unwrap(), [signed.account]);
        assert!(accounts("").unwrap().is_empty());

        let first = token_from(&realm, "ana@contoso.example", resource).await.unwrap();
        assert_eq!(first, access);
        // The second time it is still good, and nobody is asked.
        assert_eq!(token_from(&realm, "ana@contoso.example", resource).await.unwrap(), access);
        let error = token_from(&realm, "ana@contoso.example", "https://redis.azure.com").await.unwrap_err();
        assert!(error.starts_with("Sign in to Microsoft again") && !error.contains("Trace"), "{error}");

        let asked = asked.await.unwrap();
        assert!(asked[0].contains("code=c1") && asked[0].contains("code_verifier="), "{}", asked[0]);
        assert!(asked[1].starts_with("POST /t-1/") && asked[1].contains(&"r".repeat(3000)), "{}", asked[1]);
        assert!(asked[2].contains("refresh_token=r2&"), "{}", asked[2]);

        sign_out("app-test", "ANA@contoso.example").unwrap();
        assert!(accounts("app-test").unwrap().is_empty());
        let error = token_from(&realm, "ana@contoso.example", resource).await.unwrap_err();
        assert!(error.starts_with("Sign in to Microsoft as"), "{error}");
        secrets::tests::drop_test_store();
    }

    /// With a password nothing opens: one request, its token kept for that password alone, and each refusal
    /// told apart.
    #[tokio::test]
    async fn signs_in_with_a_password_and_says_why_it_could_not() {
        let access = jwt(serde_json::json!({ "exp": chrono::Utc::now().timestamp() + 3600 }));
        let no = |number: u64, code: &str| {
            let said = format!("AADSTS{number}: no.\r\nTrace ID: x");
            (400, serde_json::json!({ "error": code, "error_description": said, "error_codes": [number] }))
        };
        let (authority, asked) = directory(vec![
            (200, serde_json::json!({ "access_token": access })),
            no(50126, "invalid_grant"),
            (200, serde_json::json!({ "account_type": "Managed" })),
            no(50126, "invalid_grant"),
            (200, serde_json::json!({ "account_type": "Federated" })),
            no(50076, "invalid_grant"),
            no(65001, "invalid_grant"),
        ])
        .await;
        let realm = Realm { authority, tenant: ANY_DIRECTORY.into(), client: "app-password".into() };
        let resource = super::super::entra::SQL_RESOURCE;
        let with = |password: &'static str| with_password_at(&realm, "ana@contoso.example", password, resource);

        assert_eq!(with("s3 cret&").await.unwrap(), access);
        assert_eq!(with("s3 cret&").await.unwrap(), access, "still good: nobody is asked");
        let error = with("other").await.unwrap_err();
        assert!(error.starts_with("Invalid username or password") && !error.contains("Trace"), "{error}");
        assert!(with("other").await.unwrap_err().contains("its organization's own page"));
        assert!(with("other").await.unwrap_err().contains("needs more than a password (MFA)"));
        assert!(with("other").await.unwrap_err().contains("AADSTS65001"));
        assert!(with("").await.unwrap_err().contains("password is required"));

        let asked = asked.await.unwrap();
        assert!(asked[0].starts_with("POST /organizations/oauth2/v2.0/token"), "{}", asked[0]);
        assert!(asked[0].contains("grant_type=password") && asked[0].contains("password=s3+cret%26"), "{}", asked[0]);
        assert!(asked[2].starts_with("GET /common/UserRealm/ana@contoso.example?api-version=1.0"), "{}", asked[2]);
    }

    #[test]
    fn what_goes_into_an_address_is_checked() {
        assert!(Realm::new("contoso.example", "").is_ok_and(|realm| realm.client == DEFAULT_CLIENT));
        assert!(Realm::new("a/../b?x", "").is_err());
        assert!(Realm::new("", "id&scope=x").is_err());
    }
}
