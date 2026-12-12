use anyhow::Context;
use ferrod::{Home, Options, RunError, TOOLS_COMMAND};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let home = Home::from_env().context("finding the home folder: set HOME or FERRO_HOME")?;
    home.prepare()
        .with_context(|| format!("creating {}", home.root().display()))?;
    // An agent's session starts this copy to serve it the Board's tools; it logs nothing.
    if std::env::args().nth(1).as_deref() == Some(TOOLS_COMMAND) {
        return ferrod::serve_tools(&home).await;
    }
    let _log_flush = ferrod::init_logging(&home.logs()).context("starting the log")?;

    let options = Options {
        tool_program: std::env::current_exe().ok(),
        compat_url: Some(ferrod::COMPAT_URL.to_owned()),
        ..Options::default()
    };
    match ferrod::run(&home, options).await {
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
