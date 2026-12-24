//! How a NATS client says who it is: a user and password, a token, or an *nkey* — an Ed25519 key
//! whose seed never leaves this machine, used to sign the nonce the server greets with. A `.creds`
//! file is a JWT naming the user, and the nkey that proves it.

use base64::Engine;

use super::Spec;

/// The fields of the `CONNECT` that sign in, as the connection says to.
pub(super) fn sign_in(spec: &Spec, secret: &str, nonce: &str) -> Result<Vec<(&'static str, String)>, String> {
    Ok(match spec.sasl.as_str() {
        "none" => Vec::new(),
        "token" => vec![("auth_token", secret.to_string())],
        "user" => vec![("user", spec.user.clone()), ("pass", secret.to_string())],
        "nkey" => {
            let key = Nkey::from_seed(secret.trim())?;
            vec![("nkey", key.public()), ("sig", key.sign(nonce)?)]
        }
        "creds" => {
            let path = spec.creds_file.trim();
            if path.is_empty() {
                return Err("Choose the .creds file to sign in with.".to_string());
            }
            let text = std::fs::read_to_string(path)
                .map_err(|error| format!("The credentials file {path} can't be read: {error}"))?;
            let (jwt, seed) = section(&text, "USER JWT")
                .zip(section(&text, "USER NKEY SEED"))
                .ok_or_else(|| format!("{path} is not a NATS .creds file: it needs a user JWT and its seed."))?;
            vec![("jwt", jwt), ("sig", Nkey::from_seed(&seed)?.sign(nonce)?)]
        }
        // Saved before the ways to sign in were told apart.
        _ if !spec.user.is_empty() => vec![("user", spec.user.clone()), ("pass", secret.to_string())],
        _ if !secret.is_empty() => vec![("auth_token", secret.to_string())],
        _ => Vec::new(),
    })
}

/// The line between `-----BEGIN NATS <name>-----` (or `BEGIN <name>`) and its end.
fn section(text: &str, name: &str) -> Option<String> {
    let mut lines = text.lines().map(str::trim);
    lines.find(|line| line.starts_with("---") && line.contains("BEGIN") && line.contains(name))?;
    lines.find(|line| !line.is_empty()).filter(|line| !line.starts_with("---")).map(str::to_string)
}

struct Nkey {
    /// The prefix byte that says what the key names: a user, an account…
    kind: u8,
    pair: ring::signature::Ed25519KeyPair,
}

const SEED: u8 = 18 << 3;

impl Nkey {
    fn from_seed(text: &str) -> Result<Nkey, String> {
        let wrong = || "That is not an nkey seed: it starts with SU and has 58 characters.".to_string();
        let raw = base32_decode(text).filter(|raw| raw.len() == 36).ok_or_else(wrong)?;
        let (body, check) = raw.split_at(34);
        if crc16(body).to_le_bytes() != check || body[0] & 0xf8 != SEED {
            return Err(wrong());
        }
        let kind = (body[0] & 7) << 5 | (body[1] & 0xf8) >> 3;
        let pair = ring::signature::Ed25519KeyPair::from_seed_unchecked(&body[2..]).map_err(|_| wrong())?;
        Ok(Nkey { kind, pair })
    }

    fn public(&self) -> String {
        use ring::signature::KeyPair;
        let mut raw = vec![self.kind];
        raw.extend_from_slice(self.pair.public_key().as_ref());
        raw.extend_from_slice(&crc16(&raw).to_le_bytes());
        base32_encode(&raw)
    }

    fn sign(&self, nonce: &str) -> Result<String, String> {
        if nonce.is_empty() {
            return Err("This server doesn't sign anybody in by nkey: it sent nothing to sign.".to_string());
        }
        Ok(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(self.pair.sign(nonce.as_bytes())))
    }
}

/// CRC-16/XMODEM, the checksum every nkey ends in.
fn crc16(bytes: &[u8]) -> u16 {
    bytes.iter().fold(0, |crc, &byte| {
        (0..8).fold(crc ^ u16::from(byte) << 8, |crc, _| if crc & 0x8000 == 0 { crc << 1 } else { crc << 1 ^ 0x1021 })
    })
}

const ALPHABET: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

fn base32_decode(text: &str) -> Option<Vec<u8>> {
    let (mut out, mut held, mut bits) = (Vec::new(), 0u32, 0);
    for c in text.bytes() {
        held = held << 5 | ALPHABET.iter().position(|&known| known == c)? as u32;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push((held >> bits) as u8);
            held &= (1 << bits) - 1;
        }
    }
    Some(out)
}

fn base32_encode(bytes: &[u8]) -> String {
    let (mut out, mut held, mut bits) = (String::new(), 0u32, 0);
    for &byte in bytes {
        held = held << 8 | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(ALPHABET[(held >> bits) as usize & 31] as char);
        }
        held &= (1 << bits) - 1;
    }
    if bits > 0 {
        out.push(ALPHABET[(held << (5 - bits)) as usize & 31] as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    // The pair NATS' own documentation prints as its example.
    const EXAMPLE_SEED: &str = "SUACSSL3UAHUDXKFSNVUZRF5UHPMWZ6BFDTJ7M6USDXIEDNPPQYYYCU3VY";
    const EXAMPLE_PUBLIC: &str = "UDXU4RCSJNZOIQHZNWXHXORDPRTGNJAHAHFRGZNEEJCPQTT2M7NLCNF4";

    fn spec(sasl: &str, user: &str) -> Spec {
        Spec { sasl: sasl.into(), user: user.into(), ..Default::default() }
    }

    #[test]
    fn a_seed_gives_its_public_key_and_a_signature_the_server_can_check() {
        let fields = sign_in(&spec("nkey", ""), EXAMPLE_SEED, "a-nonce").unwrap();
        assert_eq!(fields[0], ("nkey", EXAMPLE_PUBLIC.to_string()));
        let signature = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(&fields[1].1).unwrap();
        let public = base32_decode(EXAMPLE_PUBLIC).unwrap();
        ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, &public[1..33])
            .verify(b"a-nonce", &signature)
            .unwrap();
        assert!(sign_in(&spec("nkey", ""), &EXAMPLE_SEED.replace("HUDX", "HUDY"), "n").is_err());
        assert!(sign_in(&spec("nkey", ""), EXAMPLE_SEED, "").is_err());
    }

    #[test]
    fn a_creds_file_is_its_jwt_and_its_seed() {
        let file = std::env::temp_dir().join(format!("dbflow-nats-{}.creds", std::process::id()));
        let text = format!(
            "-----BEGIN NATS USER JWT-----\neyJ0.eyJq.c2ln\n------END NATS USER JWT------\n\n\
             ************************* IMPORTANT *************************\n\n\
             -----BEGIN USER NKEY SEED-----\n{EXAMPLE_SEED}\n------END USER NKEY SEED------\n"
        );
        std::fs::write(&file, text).unwrap();
        let mut spec = spec("creds", "");
        spec.creds_file = file.to_string_lossy().into_owned();
        let fields = sign_in(&spec, "", "a-nonce");
        std::fs::remove_file(&file).ok();
        let fields = fields.unwrap();
        assert_eq!(fields[0], ("jwt", "eyJ0.eyJq.c2ln".to_string()));
        assert_eq!(fields[1].0, "sig");
    }

    #[test]
    fn an_older_connection_signs_in_as_it_did() {
        let names = |sasl: &str, user: &str, secret: &str| {
            sign_in(&spec(sasl, user), secret, "").unwrap().into_iter().map(|(name, _)| name).collect::<Vec<_>>()
        };
        assert_eq!(names("", "app", "x"), ["user", "pass"]);
        assert_eq!(names("", "", "x"), ["auth_token"]);
        assert!(names("", "", "").is_empty());
        assert!(names("none", "app", "x").is_empty());
        assert_eq!(names("token", "app", "x"), ["auth_token"]);
    }
}
