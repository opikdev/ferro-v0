/// How much the agent may do before asking. Each adapter maps these to its own permission
/// settings.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Mode {
    /// Asks before edits and commands.
    Ask,
    AcceptEdits,
    /// The agent decides what is safe to run without asking.
    #[default]
    Auto,
    /// Read-only; ends with a plan for the user to approve.
    Plan,
    FullAccess,
}
