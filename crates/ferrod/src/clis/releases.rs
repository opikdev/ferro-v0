//! Where each agent CLI publishes its releases, and the digest each one is checked against.

use anyhow::{Context, bail};
use ferro_protocol::Provider;
use serde_json::Value;
use tokio::process::Command;

const CLAUDE_RELEASES: &str = "https://downloads.claude.ai/claude-code-releases";
const CODEX_LATEST: &str = "https://api.github.com/repos/openai/codex/releases/latest";
const ANTIGRAVITY_MANIFESTS: &str =
    "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";
/// curl's own limit for a small answer, in seconds.
const LOOKUP_SECONDS: &str = "30";

/// One downloadable build of a CLI.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Release {
    pub version: String,
    pub url: String,
    pub digest: Digest,
    pub packing: Packing,
}

/// The published digest, as lowercase hex.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Digest {
    Sha256(String),
    Sha512(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Packing {
    /// The program itself, saved under its name.
    Program,
    /// A gzipped tar unpacked into the copy's folder.
    Tarball,
}

/// This Mac's processor, as each CLI names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Chip {
    Arm,
    Intel,
}

impl Chip {
    pub(crate) fn here() -> anyhow::Result<Self> {
        if !cfg!(target_os = "macos") {
            bail!("Ferro installs agent CLIs on macOS only");
        }
        match std::env::consts::ARCH {
            "aarch64" => Ok(Self::Arm),
            "x86_64" => Ok(Self::Intel),
            other => bail!("no agent CLI builds for this processor ({other})"),
        }
    }
}

/// The newest release of `provider` for `chip`.
pub(crate) async fn latest(provider: Provider, chip: Chip) -> anyhow::Result<Release> {
    match provider {
        Provider::Claude => {
            let version = fetch(&format!("{CLAUDE_RELEASES}/latest")).await?;
            let version = String::from_utf8_lossy(&version).trim().to_owned();
            let manifest =
                fetch_json(&format!("{CLAUDE_RELEASES}/{version}/manifest.json")).await?;
            claude(&version, &manifest, chip)
        }
        Provider::Codex => codex(&fetch_json(CODEX_LATEST).await?, chip),
        Provider::Antigravity => {
            let target = match chip {
                Chip::Arm => "darwin_arm64",
                Chip::Intel => "darwin_amd64",
            };
            antigravity(&fetch_json(&format!("{ANTIGRAVITY_MANIFESTS}/{target}.json")).await?)
        }
    }
}

fn claude(version: &str, manifest: &Value, chip: Chip) -> anyhow::Result<Release> {
    if !is_version(version) {
        bail!("Claude Code's download service didn't name a version; it may not serve this region");
    }
    let platform = match chip {
        Chip::Arm => "darwin-arm64",
        Chip::Intel => "darwin-x64",
    };
    let checksum = manifest["platforms"][platform]["checksum"]
        .as_str()
        .filter(|hex| is_hex(hex, 64))
        .with_context(|| format!("Claude Code {version} has no checksum for {platform}"))?;
    Ok(Release {
        version: version.to_owned(),
        url: format!("{CLAUDE_RELEASES}/{version}/{platform}/claude"),
        digest: Digest::Sha256(checksum.to_ascii_lowercase()),
        packing: Packing::Program,
    })
}

fn codex(release: &Value, chip: Chip) -> anyhow::Result<Release> {
    let tag = release["tag_name"].as_str().unwrap_or_default();
    let version = tag.strip_prefix("rust-v").unwrap_or(tag);
    if !is_version(version) {
        bail!("Codex's latest release has no version in its tag ({tag:?})");
    }
    let target = match chip {
        Chip::Arm => "aarch64-apple-darwin",
        Chip::Intel => "x86_64-apple-darwin",
    };
    let name = format!("codex-package-{target}.tar.gz");
    let asset = release["assets"]
        .as_array()
        .and_then(|assets| assets.iter().find(|asset| asset["name"] == name.as_str()))
        .with_context(|| format!("Codex {version} has no {name}"))?;
    let digest = asset["digest"]
        .as_str()
        .and_then(|digest| digest.strip_prefix("sha256:"))
        .filter(|hex| is_hex(hex, 64))
        .with_context(|| format!("Codex {version}'s {name} has no SHA-256 digest"))?;
    let url = asset["browser_download_url"]
        .as_str()
        .with_context(|| format!("Codex {version}'s {name} has no download address"))?;
    Ok(Release {
        version: version.to_owned(),
        url: url.to_owned(),
        digest: Digest::Sha256(digest.to_ascii_lowercase()),
        packing: Packing::Tarball,
    })
}

fn antigravity(manifest: &Value) -> anyhow::Result<Release> {
    let version = manifest["version"].as_str().unwrap_or_default();
    if !is_version(version) {
        bail!("Antigravity's manifest names no version");
    }
    let sha512 = manifest["sha512"]
        .as_str()
        .filter(|hex| is_hex(hex, 128))
        .with_context(|| format!("Antigravity {version} has no SHA-512 digest"))?;
    let url = manifest["url"]
        .as_str()
        .filter(|url| url.starts_with("https://storage.googleapis.com/antigravity-public/"))
        .with_context(|| {
            format!("Antigravity {version}'s download isn't on Google's own storage")
        })?;
    Ok(Release {
        version: version.to_owned(),
        url: url.to_owned(),
        digest: Digest::Sha512(sha512.to_ascii_lowercase()),
        packing: Packing::Tarball,
    })
}

fn is_version(text: &str) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

fn is_hex(text: &str, length: usize) -> bool {
    text.len() == length && text.bytes().all(|byte| byte.is_ascii_hexdigit())
}

async fn fetch(url: &str) -> anyhow::Result<Vec<u8>> {
    let output = Command::new("curl")
        .args(["-fsSL", "--max-time", LOOKUP_SECONDS, url])
        .kill_on_drop(true)
        .output()
        .await
        .context("running curl")?;
    if !output.status.success() {
        bail!(
            "couldn't reach {url}: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    Ok(output.stdout)
}

async fn fetch_json(url: &str) -> anyhow::Result<Value> {
    let body = fetch(url).await?;
    serde_json::from_slice(&body).with_context(|| format!("{url} didn't answer with JSON"))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const SHA256: &str = "5aa4a299fe6fc9d03003c1e98684b2f27ccb9ebf0f29fd0467e98eacd5ab737c";

    #[test]
    fn claude_comes_from_its_manifest_for_this_chip() {
        let manifest = json!({ "platforms": {
            "darwin-arm64": { "checksum": SHA256 },
            "darwin-x64": { "checksum": "nope" },
        }});
        let release = claude("2.1.346", &manifest, Chip::Arm).expect("a release");
        assert_eq!(
            release,
            Release {
                version: "2.1.346".to_owned(),
                url: format!("{CLAUDE_RELEASES}/2.1.346/darwin-arm64/claude"),
                digest: Digest::Sha256(SHA256.to_owned()),
                packing: Packing::Program,
            }
        );
        assert!(claude("2.1.346", &manifest, Chip::Intel).is_err());
        assert!(claude("<html>", &manifest, Chip::Arm).is_err());
    }

    #[test]
    fn codex_is_its_standalone_package_with_githubs_digest() {
        let release = json!({
            "tag_name": "rust-v0.177.3",
            "assets": [
                { "name": "codex-aarch64-apple-darwin.tar.gz", "digest": format!("sha256:{SHA256}"),
                  "browser_download_url": "https://example.com/plain" },
                { "name": "codex-package-aarch64-apple-darwin.tar.gz",
                  "digest": format!("sha256:{SHA256}"),
                  "browser_download_url": "https://example.com/package" },
            ],
        });
        let found = codex(&release, Chip::Arm).expect("a release");
        assert_eq!(
            (found.version.as_str(), found.url.as_str(), found.packing),
            ("0.177.3", "https://example.com/package", Packing::Tarball)
        );
        assert!(
            codex(&release, Chip::Intel).is_err(),
            "no Intel package listed"
        );
    }

    #[test]
    fn antigravity_downloads_only_from_googles_storage() {
        let sha512 = "e6".repeat(64);
        let manifest = |url: &str| json!({ "version": "1.5.30", "url": url, "sha512": sha512 });
        let good =
            "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.30/cli.tar.gz";
        let found = antigravity(&manifest(good)).expect("a release");
        assert_eq!(found.digest, Digest::Sha512(sha512.clone()));
        assert!(antigravity(&manifest("https://example.com/cli.tar.gz")).is_err());
    }
}
