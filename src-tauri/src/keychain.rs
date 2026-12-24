//! The macOS Keychain, through Apple's own `/usr/bin/security`.
//!
//! macOS ties an item to the program that made it, and without an Apple certificate it knows a program
//! by the hash of its file: every update is a stranger, and asks for the login password again. Opening
//! the item to any program doesn't help, because macOS keeps that hash in a second list that only a
//! certificate gets around. `security` is signed by Apple and is the same program whatever version of
//! the app calls it, so nobody is asked. `gh` and others store their tokens this way.
//!
//! It is still the Keychain: encrypted on disk, closed while the session is. What is given up is being
//! warned when another program of the same user reads an item, which neither Windows' Credential
//! Manager nor Linux's Secret Service does either.
//!
//! The secret goes in through standard input, never as an argument: those can be read by any program.

use std::io::Write;
use std::process::{Command, Output, Stdio};

use base64::Engine as _;
use sha2::{Digest, Sha256};

const TOOL: &str = "/usr/bin/security";
/// `security` cuts a line at 4096 bytes, saves what fits and runs the rest as another command.
const LONGEST_LINE: usize = 3900;
const PIECE: usize = 3000;
/// `errSecItemNotFound`, as an exit code.
const NOT_FOUND: i32 = 44;
const FORMAT: &str = "v1";

fn answer(output: &Output) -> String {
    let said = String::from_utf8_lossy(&output.stderr);
    let said = said.trim().trim_start_matches("security: ");
    if said.is_empty() {
        format!("the Keychain answered with {}", output.status)
    } else {
        said.to_string()
    }
}

fn quoted(text: &str) -> Result<String, String> {
    if text.chars().any(char::is_control) {
        return Err("a credential's name can't hold control characters".to_string());
    }
    Ok(format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\"")))
}

/// Where the pieces after the first go.
fn piece_name(account: &str, at: usize) -> String {
    if at == 0 {
        account.to_string()
    } else {
        format!("{account}~{at}")
    }
}

fn digest(secret: &str) -> String {
    hex::encode(&Sha256::digest(secret.as_bytes())[..4])
}

fn read_item(service: &str, account: &str) -> Result<Option<String>, String> {
    let output = Command::new(TOOL)
        .args(["find-generic-password", "-s", service, "-a", account, "-w"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    match output.status.code() {
        Some(0) => Ok(Some(String::from_utf8_lossy(&output.stdout).trim_end_matches('\n').to_string())),
        Some(NOT_FOUND) => Ok(None),
        _ => Err(answer(&output)),
    }
}

fn write_item(service: &str, account: &str, text: &str) -> Result<(), String> {
    let line = format!("add-generic-password -U -s {} -a {} -w \"{text}\"\n", quoted(service)?, quoted(account)?);
    if line.len() > LONGEST_LINE {
        return Err("this credential's name is too long for the Keychain".to_string());
    }
    let mut child = Command::new(TOOL)
        .arg("-i")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Dropped at the end of the statement, which is what tells `security` there is nothing more.
    let sent = child.stdin.take().map_or(Ok(()), |mut input| input.write_all(line.as_bytes()));
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(answer(&output));
    }
    sent.map_err(|e| e.to_string())
}

fn delete_item(service: &str, account: &str) -> Result<bool, String> {
    let output = Command::new(TOOL)
        .args(["delete-generic-password", "-s", service, "-a", account])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    match output.status.code() {
        Some(0) => Ok(true),
        Some(NOT_FOUND) => Ok(false),
        _ => Err(answer(&output)),
    }
}

/// `v1.<pieces>.<digest>.<first piece>`, in base64 so that nothing in a secret means anything to the
/// tool's own quoting.
pub fn write(service: &str, account: &str, secret: &str) -> Result<(), String> {
    let text = base64::engine::general_purpose::STANDARD.encode(secret);
    let pieces: Vec<&str> =
        (0..text.len().max(1)).step_by(PIECE).map(|at| &text[at..text.len().min(at + PIECE)]).collect();
    for (at, piece) in pieces.iter().enumerate().skip(1) {
        write_item(service, &piece_name(account, at), piece)?;
    }
    // Last, so that it never announces pieces that are not there yet.
    write_item(service, account, &format!("{FORMAT}.{}.{}.{}", pieces.len(), digest(secret), pieces[0]))?;
    // What was asked for is what is there: the tool has cut a value and called it a success before.
    if read(service, account)?.as_deref() != Some(secret) {
        return Err("the Keychain did not keep the credential".to_string());
    }
    Ok(())
}

pub fn read(service: &str, account: &str) -> Result<Option<String>, String> {
    let Some(first) = read_item(service, account)? else { return Ok(None) };
    let damaged = || format!("the Keychain item \"{account}\" under \"{service}\" could not be read");
    let mut fields = first.splitn(4, '.');
    let (Some(FORMAT), Some(count), Some(sum), Some(piece)) =
        (fields.next(), fields.next().and_then(|n| n.parse::<usize>().ok()), fields.next(), fields.next())
    else {
        return Err(damaged());
    };
    let mut text = piece.to_string();
    for at in 1..count {
        text.push_str(&read_item(service, &piece_name(account, at))?.ok_or_else(damaged)?);
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(text).map_err(|_| damaged())?;
    let secret = String::from_utf8(bytes).map_err(|_| damaged())?;
    if digest(&secret) == sum {
        Ok(Some(secret))
    } else {
        Err(damaged())
    }
}

pub fn delete(service: &str, account: &str) -> Result<(), String> {
    delete_item(service, account)?;
    let mut at = 1;
    while delete_item(service, &piece_name(account, at))? {
        at += 1;
    }
    Ok(())
}

#[cfg(test)]
pub fn delete_all(service: &str) {
    let gone = || Command::new(TOOL).args(["delete-generic-password", "-s", service]).output();
    while gone().is_ok_and(|output| output.status.success()) {}
}
