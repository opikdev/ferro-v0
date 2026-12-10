use anyhow::Context;
use ferrod::{Home, Options, RunError};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let home = Home::from_env().context("finding the home folder: set HOME or FERRO_HOME")?;
    home.prepare()
        .with_context(|| format!("creating {}", home.root().display()))?;
    let _log_flush = ferrod::init_logging(&home.logs()).context("starting the log")?;

    match ferrod::run(&home, Options::default()).await {
        Err(RunError::AlreadyRunning { pid }) => {
            tracing::info!(pid, "another ferrod is already serving; exiting");
            Ok(())
        }
        Err(error) => {
            tracing::error!(%error, "ferrod failed");
            Err(error.into())
        }
        Ok(()) => Ok(()),
    }
}
