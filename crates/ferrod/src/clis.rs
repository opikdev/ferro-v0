//! Ferro's own copies of the agent CLIs, for when the user has none that works. Each comes from
//! the CLI's official releases, checked against the published digest, in a folder per version
//! under Ferro's home. They're read-only so a CLI's own updater can't swap them mid-thread;
//! Ferro updates them by installing the next version beside the last.

mod releases;

use std::io;
use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::path::{Path, PathBuf};
use std::process::Stdio;

use anyhow::{Context, bail};
use ferro_protocol::{Fit, Provider};
use tokio::process::Command;

use crate::compat::Compat;
use crate::home::Home;
use crate::readiness;

use self::releases::{Chip, Digest, Packing, Release};

/// `ferrod install-cli <provider>` installs Ferro's copy, printing its progress.
pub const INSTALL_COMMAND: &str = "install-cli";
/// The folder each provider's live version is reached through.
const CURRENT: &str = "current";
/// The live version and the one before it, to go back to.
const KEPT_VERSIONS: usize = 2;
const READ_ONLY_DIR: u32 = 0o555;
const WRITABLE_DIR: u32 = 0o755;
/// Write bits, taken off files so nothing rewrites them in place.
const WRITE_BITS: u32 = 0o222;

/// The program in a copy's folder.
fn program_in(provider: Provider, folder: &Path) -> PathBuf {
    match provider {
        Provider::Claude => folder.join("claude"),
        Provider::Codex => folder.join("bin").join("codex"),
        Provider::Antigravity => folder.join("antigravity"),
    }
}

/// Ferro's live copy of `provider`, if it has one.
pub(crate) fn current(clis: &Path, provider: Provider) -> Option<PathBuf> {
    let program = program_in(provider, &clis.join(provider.as_str()).join(CURRENT));
    program.is_file().then_some(program)
}

/// Whether `program` is one of Ferro's copies rather than the user's.
pub(crate) fn is_ours(clis: &Path, program: &Path) -> bool {
    program.starts_with(clis)
}

/// Installs the newest release of `provider` that works with this Ferro, saying what it does.
pub async fn install(home: &Home, provider: Provider) -> anyhow::Result<()> {
    let name = provider.name();
    println!("Finding the newest {name}…");
    let release = releases::latest(provider, Chip::here()?).await?;
    match Compat::load(home.compat()).fit(provider, Some(&release.version)) {
        Fit::Works => {}
        Fit::TooOld { minimum } => {
            bail!(
                "{name} {} is older than Ferro needs ({minimum})",
                release.version
            )
        }
        Fit::Broken => bail!("{name} {} doesn't work with Ferro yet", release.version),
    }
    println!("Installing {name} {}…", release.version);
    let program = install_release(&home.clis(), provider, &release).await?;
    println!(
        "Installed {name} {} at {}",
        release.version,
        program.display()
    );
    Ok(())
}

/// Downloads, checks and unpacks `release`, then makes it the live copy.
pub(crate) async fn install_release(
    clis: &Path,
    provider: Provider,
    release: &Release,
) -> anyhow::Result<PathBuf> {
    let root = clis.join(provider.as_str());
    tokio::fs::create_dir_all(&root).await?;
    let folder = root.join(&release.version);
    if !program_in(provider, &folder).is_file() {
        let staging = root.join(format!(".staging-{}", release.version));
        remove_copy(&staging).await?;
        tokio::fs::create_dir_all(&staging).await?;
        let unpacked = unpack(provider, release, &staging).await;
        if let Err(error) = unpacked {
            remove_copy(&staging).await?;
            return Err(error);
        }
        remove_copy(&folder).await?;
        tokio::fs::rename(&staging, &folder).await?;
        lock(&folder).await?;
    }
    make_current(&root, &release.version).await?;
    prune(&root, &release.version).await?;
    Ok(program_in(provider, &root.join(CURRENT)))
}

async fn unpack(provider: Provider, release: &Release, staging: &Path) -> anyhow::Result<()> {
    let download = staging.join(".download");
    // Progress goes to the terminal the step runs in.
    let fetched = Command::new("curl")
        .args(["-fL", "--progress-bar", "-o"])
        .arg(&download)
        .arg(&release.url)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .status()
        .await
        .context("running curl")?;
    if !fetched.success() {
        bail!("couldn't download {}", release.url);
    }
    verify(&download, &release.digest).await?;
    match release.packing {
        Packing::Program => {
            let program = program_in(provider, staging);
            tokio::fs::rename(&download, &program).await?;
            tokio::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).await?;
        }
        Packing::Tarball => {
            let unpacked = Command::new("tar")
                .arg("-xzf")
                .arg(&download)
                .arg("-C")
                .arg(staging)
                .kill_on_drop(true)
                .status()
                .await
                .context("running tar")?;
            tokio::fs::remove_file(&download).await?;
            if !unpacked.success() {
                bail!("couldn't unpack {}", release.url);
            }
        }
    }
    let program = program_in(provider, staging);
    if readiness::version(&program).await.is_none() {
        bail!("{} {} didn't start", provider.name(), release.version);
    }
    Ok(())
}

async fn verify(file: &Path, digest: &Digest) -> anyhow::Result<()> {
    let (bits, expected) = match digest {
        Digest::Sha256(hex) => ("256", hex),
        Digest::Sha512(hex) => ("512", hex),
    };
    let output = Command::new("shasum")
        .args(["-a", bits])
        .arg(file)
        .output()
        .await
        .context("running shasum")?;
    let text = String::from_utf8_lossy(&output.stdout);
    let actual = text.split_whitespace().next().unwrap_or_default();
    if !output.status.success() || actual != expected {
        bail!("the download doesn't match its published SHA-{bits}; nothing was installed");
    }
    Ok(())
}

/// Points `current` at `version` in one step, so a thread starting now gets one or the other.
async fn make_current(root: &Path, version: &str) -> io::Result<()> {
    let next = root.join(".current-next");
    match tokio::fs::remove_file(&next).await {
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    symlink(version, &next)?;
    tokio::fs::rename(&next, root.join(CURRENT)).await
}

/// Removes versions beyond the live one and the one before it, oldest first.
async fn prune(root: &Path, live: &str) -> io::Result<()> {
    let mut versions = Vec::new();
    let mut entries = tokio::fs::read_dir(root).await?;
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name().to_string_lossy().into_owned();
        let meta = entry.metadata().await?;
        if name.starts_with('.') || name == CURRENT || name == live || !meta.is_dir() {
            continue;
        }
        versions.push((meta.modified()?, entry.path()));
    }
    versions.sort_by_key(|(modified, _)| std::cmp::Reverse(*modified));
    for (_, old) in versions.into_iter().skip(KEPT_VERSIONS - 1) {
        remove_copy(&old).await?;
    }
    Ok(())
}

/// Takes write access off a copy, folders included.
async fn lock(folder: &Path) -> io::Result<()> {
    set_writable(folder.to_owned(), false).await
}

async fn remove_copy(folder: &Path) -> io::Result<()> {
    if tokio::fs::symlink_metadata(folder).await.is_err() {
        return Ok(());
    }
    set_writable(folder.to_owned(), true).await?;
    tokio::fs::remove_dir_all(folder).await
}

async fn set_writable(folder: PathBuf, writable: bool) -> io::Result<()> {
    tokio::task::spawn_blocking(move || walk(&folder, writable))
        .await
        .map_err(io::Error::other)?
}

/// Folders are opened before their insides change and closed after, so a read-only folder
/// never blocks the walk.
fn walk(path: &Path, writable: bool) -> io::Result<()> {
    let meta = std::fs::symlink_metadata(path)?;
    if meta.is_symlink() {
        return Ok(());
    }
    if meta.is_dir() {
        if writable {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(WRITABLE_DIR))?;
        }
        for entry in std::fs::read_dir(path)? {
            walk(&entry?.path(), writable)?;
        }
        if !writable {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(READ_ONLY_DIR))?;
        }
        return Ok(());
    }
    let mode = meta.permissions().mode();
    let mode = if writable {
        mode | 0o200
    } else {
        mode & !WRITE_BITS
    };
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FAKE_CLAUDE: &str = "#!/bin/sh\necho \"2.1.400 (Claude Code)\"\n";

    async fn sha256(file: &Path) -> String {
        let output = Command::new("shasum")
            .args(["-a", "256"])
            .arg(file)
            .output()
            .await
            .expect("shasum runs");
        String::from_utf8_lossy(&output.stdout)
            .split_whitespace()
            .next()
            .expect("a digest")
            .to_owned()
    }

    async fn release_of(dir: &Path, version: &str, script: &str) -> Release {
        let file = dir.join(format!("claude-{version}"));
        tokio::fs::write(&file, script).await.expect("writes");
        Release {
            version: version.to_owned(),
            url: format!("file://{}", file.display()),
            digest: Digest::Sha256(sha256(&file).await),
            packing: Packing::Program,
        }
    }

    #[tokio::test]
    async fn installs_a_checked_copy_read_only_and_keeps_one_version_back() {
        let dir = tempfile::tempdir().expect("a folder");
        let clis = dir.path().join("clis");
        for version in ["2.1.398", "2.1.399", "2.1.400"] {
            let release = release_of(dir.path(), version, FAKE_CLAUDE).await;
            install_release(&clis, Provider::Claude, &release)
                .await
                .expect("installs");
        }

        let live = current(&clis, Provider::Claude).expect("a live copy");
        assert_eq!(readiness::version(&live).await.as_deref(), Some("2.1.400"));
        let root = clis.join("claude");
        let mut kept: Vec<String> = std::fs::read_dir(&root)
            .expect("lists")
            .map(|entry| {
                entry
                    .expect("an entry")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        kept.sort();
        assert_eq!(kept, ["2.1.399", "2.1.400", "current"]);
        let mode = std::fs::metadata(root.join("2.1.400").join("claude"))
            .expect("the program")
            .permissions()
            .mode();
        assert_eq!(mode & WRITE_BITS, 0, "no one can rewrite it");
        assert!(is_ours(&clis, &live));

        remove_copy(&root)
            .await
            .expect("a read-only copy can still be removed");
    }

    #[tokio::test]
    async fn a_download_that_doesnt_match_its_digest_installs_nothing() {
        let dir = tempfile::tempdir().expect("a folder");
        let clis = dir.path().join("clis");
        let mut release = release_of(dir.path(), "2.1.400", FAKE_CLAUDE).await;
        release.digest = Digest::Sha256("0".repeat(64));

        let refused = install_release(&clis, Provider::Claude, &release).await;
        assert!(
            refused
                .expect_err("refused")
                .to_string()
                .contains("SHA-256"),
            "says why"
        );
        assert_eq!(current(&clis, Provider::Claude), None);
        let left = std::fs::read_dir(clis.join("claude"))
            .expect("lists")
            .count();
        assert_eq!(left, 0, "nothing half-installed is left");
    }
}
