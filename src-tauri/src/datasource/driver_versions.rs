//! Which versions of a driver there are, and pinning the one the user picks.
//!
//! The catalogue names one version of each driver, with the hash its file must have. A server that
//! only speaks to an older driver — or a fix that only came out in a newer one — needs another, so
//! the repository the driver comes from is asked which it has, and the one chosen is pinned the way
//! the catalogue pins its own: with the hash the repository publishes beside the file, kept in the
//! driver's settings. From then on it is a file like any other: verified once, and the same every
//! time it is downloaded.

use futures_util::future::try_join_all;

use super::catalog::{self, DriverDef, DriverFile};
use super::drivers::DriverSettings;

/// The Maven version all of a driver's own files share — its first file's. The others are libraries
/// it needs (`bson`, `cache-api`), which keep the version the catalogue gives them.
fn own_version(def: &DriverDef) -> Option<&str> {
    maven_version(def.files.first()?)
}

fn maven_version(file: &DriverFile) -> Option<&str> {
    file.maven.as_deref()?.split(':').nth(2)
}

/// `group:artifact[:classifier]`: a file whatever its version.
fn identity(file: &DriverFile) -> Option<String> {
    let mut parts: Vec<&str> = file.maven.as_deref()?.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    parts.remove(2);
    Some(parts.join(":"))
}

/// The files a driver is made of: the catalogue's, with the chosen version's in their place.
pub fn files(def: &DriverDef, settings: &DriverSettings) -> Vec<DriverFile> {
    let chosen = |file: &DriverFile| {
        let id = identity(file)?;
        settings.version_files.iter().find(|other| identity(other).as_ref() == Some(&id)).cloned()
    };
    def.files.iter().map(|file| chosen(file).unwrap_or_else(|| file.clone())).collect()
}

/// The numbers a version is ordered by, and the Java it was built for when it says one
/// (`13.6.0.jre11`). `None` for what isn't a finished release: previews, betas, candidates.
fn read(version: &str) -> Option<(Vec<u64>, Option<u32>)> {
    let mut numbers = Vec::new();
    let mut java = None;
    for part in version.split(['.', '-']) {
        if let Ok(number) = part.strip_prefix("patch").unwrap_or(part).parse() {
            numbers.push(number);
        } else {
            let release = ["jre", "jdk", "java"].iter().find_map(|prefix| part.strip_prefix(prefix))?;
            java = Some(release.parse().ok()?);
        }
    }
    (!numbers.is_empty()).then_some((numbers, java))
}

/// The versions worth offering, newest first. One published once per Java appears once: in the
/// build the catalogue uses, or the newest one the runtime can run.
fn offered(published: &[&str], usual: &str) -> Vec<String> {
    let wanted = read(usual).and_then(|(_, java)| java);
    let mut found: Vec<(Vec<u64>, Option<u32>, &str)> = published
        .iter()
        .filter_map(|version| read(version).map(|(numbers, java)| (numbers, java, *version)))
        .filter(|(_, java, _)| java.is_none_or(|java| java <= catalog::java_release()))
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| (b.1 == wanted, b.1).cmp(&(a.1 == wanted, a.1))));
    found.dedup_by(|next, kept| next.0 == kept.0);
    found.into_iter().map(|(_, _, version)| version.to_string()).collect()
}

fn driver(driver_id: &str) -> Result<(&'static DriverDef, &'static str), String> {
    let def = catalog::driver(driver_id).ok_or_else(|| format!("`{driver_id}` is not a driver this build knows."))?;
    let version = own_version(def)
        .ok_or_else(|| format!("{} is published in a single version. Add another one by hand.", def.name))?;
    Ok((def, version))
}

fn reason(error: &reqwest::Error) -> String {
    crate::net::root_cause(error).unwrap_or_else(|| error.to_string())
}

/// The versions of a driver its repository has. Empty when the repository doesn't list them, which
/// Elastic's doesn't.
pub async fn list(driver_id: &str) -> Result<Vec<String>, String> {
    let (def, usual) = driver(driver_id)?;
    let file = &def.files[0];
    let source = file.source_url()?;
    let folder = source.rsplitn(3, '/').nth(2).ok_or("the driver's file has no folder")?;
    let response = crate::download::client()?
        .get(format!("{folder}/maven-metadata.xml"))
        .send()
        .await
        .map_err(|e| format!("Couldn't ask which versions of {} there are: {}", def.name, reason(&e)))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    let text = response
        .error_for_status()
        .map_err(|e| format!("Couldn't ask which versions of {} there are: {e}", def.name))?
        .text()
        .await
        .map_err(|e| format!("Couldn't read the versions of {}: {e}", def.name))?;
    let published: Vec<&str> =
        text.split("<version>").skip(1).filter_map(|rest| rest.split("</version>").next()).map(str::trim).collect();
    Ok(offered(&published, usual))
}

/// The files of one version of a driver, each with the size and hash its repository publishes. Empty
/// for the catalogue's own version, which is already pinned.
pub async fn pin(driver_id: &str, version: &str) -> Result<Vec<DriverFile>, String> {
    let (def, usual) = driver(driver_id)?;
    let version = version.trim();
    // It becomes part of an address and of a file's name.
    if version.is_empty()
        || !version.chars().all(|c| c.is_ascii_alphanumeric() || ".-_+".contains(c))
        || version.contains("..")
    {
        return Err(format!("`{version}` is not a version."));
    }
    if version == usual {
        return Ok(Vec::new());
    }
    let client = crate::download::client()?;
    try_join_all(
        def.files
            .iter()
            .filter(|file| maven_version(file) == Some(usual))
            .map(|file| pin_file(&client, &def.name, at_version(file, usual, version), version)),
    )
    .await
}

/// A file's coordinates and name moved to another version, not pinned yet.
fn at_version(file: &DriverFile, usual: &str, version: &str) -> DriverFile {
    let coords = file.maven.as_deref().map(|coords| {
        coords.split(':').enumerate().map(|(i, part)| if i == 2 { version } else { part }).collect::<Vec<_>>().join(":")
    });
    DriverFile {
        maven: coords,
        name: file.name.replacen(&format!("-{usual}"), &format!("-{version}"), 1),
        size: 0,
        sha1: None,
        sha256: None,
        ..file.clone()
    }
}

async fn pin_file(
    client: &reqwest::Client,
    driver: &str,
    mut file: DriverFile,
    version: &str,
) -> Result<DriverFile, String> {
    let url = file.source_url()?;
    let fail = |e: reqwest::Error| format!("Couldn't look up {driver} {version}: {}", reason(&e));
    let head = client.head(&url).header(reqwest::header::ACCEPT_ENCODING, "identity").send().await.map_err(fail)?;
    if head.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(format!(
            "There is no {driver} {version} to download: {} isn't published. Pick another version.",
            file.name
        ));
    }
    let head = head.error_for_status().map_err(fail)?;
    file.size = head
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok()?.parse().ok())
        .unwrap_or_default();
    for (kind, length) in [("sha256", 64), ("sha1", 40)] {
        let response = client.get(format!("{url}.{kind}")).send().await.map_err(fail)?;
        if !response.status().is_success() {
            continue;
        }
        let text = response.text().await.map_err(fail)?;
        // Some publish the name after the hash, as `shasum` prints it.
        let hash = text.split_whitespace().next().unwrap_or_default().to_ascii_lowercase();
        if hash.len() == length && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            *(if kind == "sha256" { &mut file.sha256 } else { &mut file.sha1 }) = Some(hash);
            return Ok(file);
        }
    }
    Err(format!("{} is published without a checksum, so DBFlow won't run it. Pick another version.", file.name))
}

/// Whether `name` is this file in some version: `derby-10.16.1.1.jar` for `derby-10.17.1.0.jar`, and
/// not `derbyshared-…`.
pub fn same_artifact(file: &DriverFile, name: &str) -> bool {
    let Some(version) = maven_version(file) else { return file.name == name };
    let Some((before, after)) = file.name.split_once(&format!("-{version}")) else { return file.name == name };
    name.strip_prefix(before)
        .and_then(|rest| rest.strip_prefix('-'))
        .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()) && rest.ends_with(after))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finished_releases_are_offered_once_newest_first() {
        let sqlserver = [
            "12.10.2.jre8",
            "12.10.2.jre11",
            "13.6.1.jre8",
            "13.6.1.jre11",
            "14.1.0.jre11-preview",
            "9.4.0.jre16",
            "9.4.0.jre8",
        ];
        assert_eq!(offered(&sqlserver, "13.6.0.jre11"), ["13.6.1.jre11", "12.10.2.jre11", "9.4.0.jre16"]);
        let others =
            ["0.3.2", "0.3.2-patch2", "0.3.2-patch11", "0.10.0-rc1", "0.9.9", "12.1.5.0_special_89304", "4.0.0-beta-1"];
        assert_eq!(offered(&others, "0.10.0"), ["0.9.9", "0.3.2-patch11", "0.3.2-patch2", "0.3.2"]);
        assert_eq!(
            offered(&["5.0.1.java8", "5.0.1.java11", "6.0.7", "1.0.java25"], "6.0.6"),
            ["6.0.7", "5.0.1.java11"]
        );
    }

    #[test]
    fn every_catalogue_file_can_be_moved_to_another_version() {
        for def in catalog::drivers() {
            let Some(usual) = own_version(def) else { continue };
            for file in def.files.iter().filter(|file| maven_version(file) == Some(usual)) {
                let moved = at_version(file, usual, "9.9.9");
                assert!(moved.name.contains("-9.9.9") && !moved.name.contains(usual), "{}: {}", def.id, moved.name);
                assert!(moved.source_url().unwrap().contains("/9.9.9/"), "{}", def.id);
                assert!(same_artifact(file, &moved.name), "{}: {}", def.id, moved.name);
            }
        }
    }

    #[test]
    fn the_chosen_version_replaces_the_drivers_own_files_and_no_others() {
        let def = catalog::driver("informix").unwrap();
        let usual = own_version(def).unwrap();
        let chosen = DriverFile { sha1: Some("a".repeat(40)), ..at_version(&def.files[0], usual, "4.50.10") };
        let settings = DriverSettings { version: "4.50.10".into(), version_files: vec![chosen], ..Default::default() };
        let names: Vec<String> = files(def, &settings).into_iter().map(|file| file.name).collect();
        assert_eq!(names, ["jdbc-4.50.10.jar".to_string(), def.files[1].name.clone()]);
        assert_eq!(files(def, &DriverSettings::default())[0].name, def.files[0].name);
    }

    #[test]
    fn another_artifact_with_a_longer_name_is_not_the_same_one() {
        let def = catalog::driver("derby-embedded").unwrap();
        assert!(same_artifact(&def.files[0], "derby-10.15.2.0.jar"));
        assert!(!same_artifact(&def.files[0], "derbyshared-10.15.2.0.jar"));
        assert!(!same_artifact(&def.files[0], "derby-tools.jar"));
    }

    #[tokio::test]
    async fn a_version_that_is_not_one_is_refused_before_asking() {
        for version in ["", "../../x", "1/2", "1 2"] {
            assert!(pin("trino", version).await.unwrap_err().contains("is not a version"));
        }
        assert!(list("athena").await.is_err());
    }

    /// Against Maven Central itself.
    #[tokio::test]
    #[ignore = "needs the network"]
    async fn maven_central_answers_versions_and_hashes() {
        let versions = list("sqlserver-jdbc").await.unwrap();
        assert!(versions.contains(&"12.10.2.jre11".to_string()), "{versions:?}");
        let pinned = pin("sqlserver-jdbc", "12.10.2.jre11").await.unwrap();
        assert!(pinned[0].size > 1_000_000 && pinned[0].sha1.is_some() | pinned[0].sha256.is_some());
        assert_eq!(pin("derby-embedded", "10.16.1.1").await.unwrap().len(), 3);
        assert!(pin("derby-embedded", "10.1.1.0").await.unwrap_err().contains("isn't published"));
        assert!(list("elasticsearch").await.unwrap().is_empty());
    }
}
