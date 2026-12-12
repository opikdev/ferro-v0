//! Moves a thread down its workflow's line: after each finished turn, checks and review; on the
//! user's click, ship; then watch CI and merge.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use ferro_agents::SessionParams;
use ferro_protocol::{
    CheckResult, CiCheck, CiState, EventBody, Gate, ItemKind, Line, Millis, Notice, PromptSource,
    Provider, PullRequest, Stage, Thread, ThreadId, ThreadState, TurnStatus, Verdict,
};
use tokio_util::sync::CancellationToken;

use super::queue::WorkEnded;
use super::{HEAD, ThreadError, Threads};
use crate::lifecycle::{Counter, Hold};
use crate::stations::forge::{CiRun, GitHub, Outcome, PrState, PrStatus};
use crate::stations::{checks, commit_message, review};
use crate::{git, project_config};

/// How much of the agent's last reply opens the pull request's description.
const MAX_SUMMARY_CHARS: usize = 2000;
const INTERRUPTED_CHECKS: &str =
    "Ferro stopped before it finished checking. Send a message to try again.";

/// How the line reaches the forge.
pub(crate) struct ForgeOptions {
    /// Where to find `gh` instead of on the user's `PATH`.
    pub(crate) gh: Option<PathBuf>,
    /// How often an open pull request's CI is looked at.
    pub(crate) poll: Duration,
}

impl Threads {
    /// Moves the line on after a turn ends: a finished turn gets checked.
    pub(super) fn after_turn(self: &Arc<Self>, thread: ThreadId, status: TurnStatus) {
        let Ok(Some(record)) = self.store.thread(thread) else {
            return;
        };
        let Some(line) = record.line else { return };
        if status != TurnStatus::Completed || line.stage == Stage::Done {
            return;
        }
        let Some(cancel) = self.begin_line_work(thread) else {
            return;
        };
        let threads = Arc::clone(self);
        self.spawn_line_work(thread, cancel, None, async move {
            threads.check_and_review(thread).await
        });
    }

    async fn check_and_review(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let _busy = Hold::new(&self.activity, Counter::Turns);
        let line = self.move_line(thread, ThreadState::Running, |line| {
            line.stage = Stage::Checks;
            line.gate = None;
        })?;
        let record = self.rebased(thread).await?;
        let results = self.run_checks(&record, line.rounds).await?;
        let failed: Vec<&CheckResult> = results.iter().filter(|check| !check.passed).collect();
        if !failed.is_empty() {
            return self
                .fix(thread, PromptSource::Checks, &checks_prompt(&failed))
                .await;
        }

        if line.pr.is_some() {
            return self.push_fix(thread, &record).await;
        }

        if line.workflow.has(Stage::Review) {
            self.update_line(thread, |line| line.stage = Stage::Review)?;
            let verdict = self.review(&record, &results).await?;
            self.append(
                thread,
                EventBody::Reviewed {
                    verdict: verdict.clone(),
                },
            )?;
            if !verdict.approved {
                return self
                    .fix(thread, PromptSource::Review, &review_prompt(&verdict))
                    .await;
            }
        }

        self.move_line(thread, ThreadState::NeedsYou, |line| {
            line.stage = Stage::Ship;
            line.gate = Some(Gate::Ship);
        })?;
        Ok(())
    }

    async fn run_checks(
        &self,
        record: &Thread,
        round: u32,
    ) -> Result<Vec<CheckResult>, ThreadError> {
        let worktree = &record.worktree.path;
        let folder = self.folder(record.project)?;
        let mut results = Vec::new();
        let own = self.own_commands(record.project).await?;
        for check in checks::for_project(&folder, worktree, own) {
            results.push(checks::run(worktree, &check).await);
        }
        self.append(
            record.id,
            EventBody::ChecksRan {
                round,
                results: results.clone(),
            },
        )?;
        Ok(results)
    }

    /// The thread, with its base moved up if its change was rebased, so its diff stays its own.
    async fn rebased(&self, thread: ThreadId) -> Result<Thread, ThreadError> {
        let record = self.record(thread)?;
        let Ok(fork) = git::fork_point(&record.worktree.path, &record.worktree.target).await else {
            return Ok(record);
        };
        if fork == record.worktree.base {
            return Ok(record);
        }
        let updated = self
            .store
            .set_base(thread, &fork)?
            .ok_or(ThreadError::NoThread(thread))?;
        self.notify(Notice::ThreadUpdated(Box::new(updated.clone())));
        Ok(updated)
    }

    async fn review(
        &self,
        record: &Thread,
        checks: &[CheckResult],
    ) -> Result<Verdict, ThreadError> {
        let program = self.providers.program(record.provider).await??;
        let worktree = &record.worktree.path;
        let diff = git::diff(
            worktree,
            &record.worktree.base,
            &git::snapshot(worktree, None).await?,
            git::Whitespace::Shown,
        )
        .await?;
        let task = self.first_prompt(record.id)?;
        let (tools, _token) = self.tools.issue(record.id).unzip();
        let follow_ups = tools.is_some();
        let params = SessionParams {
            program,
            cwd: worktree.clone(),
            mode: ferro_agents::Mode::Plan,
            model: record.model.clone(),
            effort: record.effort,
            resume: None,
            untrusted: self.untrusted(record.project, worktree).await?,
            readable: vec![self.attachments.root().to_path_buf()],
            tools,
            instructions: None,
        };
        let request = review::Request {
            task: &task,
            diff: &diff,
            checks,
            follow_ups,
        };
        let thread = record.id;
        Ok(review::review(record.provider, params, &request, |micros| {
            self.record_spend(thread, micros);
        })
        .await?)
    }

    /// Sends what failed back to the agent, or stops the line once it has had its rounds.
    async fn fix(
        self: &Arc<Self>,
        thread: ThreadId,
        source: PromptSource,
        prompt: &str,
    ) -> Result<(), ThreadError> {
        let record = self.record(thread)?;
        let line = record.line.ok_or(ThreadError::NoLine)?;
        if !self.within_budget()? {
            return Err(ThreadError::OverBudget);
        }
        if self.over_thread_budget(thread)? {
            return Err(ThreadError::ThreadOverBudget);
        }
        let rounds = u32::from(project_config::config(&self.folder(record.project)?).fix_rounds);
        if line.rounds >= rounds {
            let what = match source {
                PromptSource::Review => "The Reviewer still wants changes",
                PromptSource::Ci => "CI still fails",
                PromptSource::Conflict => "The change still conflicts with its base branch",
                PromptSource::Checks | PromptSource::User => "The checks still fail",
            };
            return Err(ThreadError::OutOfRounds(format!(
                "{what} after {rounds} fix {}.",
                if rounds == 1 { "round" } else { "rounds" }
            )));
        }
        self.update_line(thread, |line| {
            line.rounds += 1;
            line.stage = if line.pr.is_some() {
                Stage::Merge
            } else {
                Stage::Build
            };
        })?;
        self.send_as(thread, prompt.to_owned(), source, Vec::new())
            .await
    }

    /// Lands a fix made after the pull request opened: commit it and push it there.
    async fn push_fix(
        self: &Arc<Self>,
        thread: ThreadId,
        record: &Thread,
    ) -> Result<(), ThreadError> {
        let worktree = &record.worktree.path;
        if git::is_dirty(worktree).await? {
            let message = self.commit_message(record).await;
            git::commit_all(worktree, &message).await?;
        }
        git::push(worktree, &record.worktree.branch).await?;
        let head = git::head(worktree).await?;
        self.move_line(thread, ThreadState::Idle, |line| {
            line.stage = Stage::Merge;
            if let Some(pr) = &mut line.pr {
                pr.head = head;
                pr.ci = CiState::Pending;
            }
        })?;
        // Checking stopped the watch; CI runs again on the new head.
        self.watch(thread);
        Ok(())
    }

    /// Commits the change and opens its pull request, or readies a local merge without a forge.
    pub(crate) fn ship(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let line = self.record(thread)?.line.ok_or(ThreadError::NoLine)?;
        if line.gate != Some(Gate::Ship) {
            return Err(ThreadError::NotReady("ship"));
        }
        let cancel = self.begin_line_work(thread).ok_or(ThreadError::Busy)?;
        let threads = Arc::clone(self);
        self.spawn_line_work(thread, cancel, Some("Couldn't ship"), async move {
            threads.ship_now(thread).await
        });
        Ok(())
    }

    async fn ship_now(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let _busy = Hold::new(&self.activity, Counter::Turns);
        let line = self.move_line(thread, ThreadState::Running, |line| line.gate = None)?;
        let record = self.record(thread)?;
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        let worktree = &record.worktree.path;
        if git::is_dirty(worktree).await? {
            let message = self.commit_message(&record).await;
            git::commit_all(worktree, &message).await?;
        }
        let head = git::head(worktree).await?;
        if head == record.worktree.base {
            return Err(ThreadError::NothingToShip);
        }

        let Some(github) = GitHub::detect(&project.path, self.forge.gh.as_deref()).await else {
            self.append(
                thread,
                EventBody::Shipped {
                    commit: head,
                    pr: None,
                },
            )?;
            if line.workflow.has(Stage::Merge) {
                self.move_line(thread, ThreadState::NeedsYou, |line| {
                    line.stage = Stage::Merge;
                    line.gate = Some(Gate::Merge);
                })?;
                return Ok(());
            }
            return self
                .merge_locally(thread, &record, &record.worktree.target)
                .await;
        };

        git::push(worktree, &record.worktree.branch).await?;
        let body = self.pr_body(thread)?;
        let (number, url) = github
            .open_pr(
                worktree,
                &record.worktree.target,
                &record.worktree.branch,
                &record.title,
                &body,
            )
            .await?;
        let pr = PullRequest {
            number,
            url,
            head: head.clone(),
            ci: CiState::Pending,
        };
        self.append(
            thread,
            EventBody::Shipped {
                commit: head,
                pr: Some(pr.clone()),
            },
        )?;
        let watch = line.workflow.has(Stage::Merge);
        self.move_line(thread, ThreadState::Idle, |line| {
            line.pr = Some(pr);
            line.stage = if watch { Stage::Merge } else { Stage::Done };
        })?;
        if watch {
            self.watch(thread);
        }
        Ok(())
    }

    /// Merges the thread's change: the pull request when there is one, otherwise locally.
    pub(crate) fn merge(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let line = self.record(thread)?.line.ok_or(ThreadError::NoLine)?;
        if line.gate != Some(Gate::Merge) {
            return Err(ThreadError::NotReady("merge"));
        }
        let cancel = self.begin_line_work(thread).ok_or(ThreadError::Busy)?;
        let threads = Arc::clone(self);
        self.spawn_line_work(thread, cancel, Some("Couldn't merge"), async move {
            threads.merge_now(thread).await
        });
        Ok(())
    }

    async fn merge_now(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let _busy = Hold::new(&self.activity, Counter::Turns);
        let line = self.move_line(thread, ThreadState::Running, |line| line.gate = None)?;
        let record = self.record(thread)?;
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        match line.pr {
            Some(pr) => {
                let github = GitHub::detect(&project.path, self.forge.gh.as_deref())
                    .await
                    .ok_or(ThreadError::NoForge)?;
                github.merge(&project.path, pr.number, &pr.head).await?;
                self.finish(thread, &record, &record.worktree.target, true)
                    .await
            }
            None => {
                self.merge_locally(thread, &record, &record.worktree.target)
                    .await
            }
        }
    }

    async fn merge_locally(
        self: &Arc<Self>,
        thread: ThreadId,
        record: &Thread,
        base: &str,
    ) -> Result<(), ThreadError> {
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        let worktree = &record.worktree.path;
        if !git::is_ancestor(worktree, base, HEAD).await? {
            // Another change landed first: catch up, and check the two together before landing.
            if git::rebase(worktree, base).await.is_err() {
                return self
                    .fix(thread, PromptSource::Conflict, &local_conflict_prompt(base))
                    .await;
            }
            let record = self.rebased(thread).await?;
            let rounds = record.line.as_ref().map_or_default(|line| line.rounds);
            let results = self.run_checks(&record, rounds).await?;
            let failed: Vec<&CheckResult> = results.iter().filter(|check| !check.passed).collect();
            if !failed.is_empty() {
                return self
                    .fix(thread, PromptSource::Checks, &checks_prompt(&failed))
                    .await;
            }
        }
        let subject = git::recent_subjects(worktree, 1).await?;
        git::squash_merge(&project.path, base, &record.worktree.branch, &subject).await?;
        self.finish(thread, record, base, false).await
    }

    /// Settles a merged thread: its terminals and agent stop, and its worktree and branch go.
    async fn finish(
        self: &Arc<Self>,
        thread: ThreadId,
        record: &Thread,
        base: &str,
        remote_branch: bool,
    ) -> Result<(), ThreadError> {
        self.append(
            thread,
            EventBody::Merged {
                into: base.to_owned(),
            },
        )?;
        self.terminals.close_thread(thread);
        self.runs.lock().await.remove(&thread);
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        if remote_branch
            && let Err(error) =
                git::delete_remote_branch(&project.path, &record.worktree.branch).await
        {
            tracing::warn!(%thread, %error, "couldn't delete the merged branch on the remote");
        }
        if let Err(error) = git::remove_worktree(
            &project.path,
            &record.worktree.path,
            &record.worktree.branch,
        )
        .await
        {
            tracing::warn!(%thread, %error, "kept the worktree of a merged thread");
        }
        self.move_line(thread, ThreadState::Idle, |line| {
            line.stage = Stage::Done;
            line.gate = None;
        })?;
        Ok(())
    }

    pub(crate) fn set_merge_when_green(
        self: &Arc<Self>,
        thread: ThreadId,
        on: bool,
    ) -> Result<(), ThreadError> {
        let line = self.update_line(thread, |line| line.merge_when_green = on)?;
        let green = line.pr.as_ref().is_some_and(|pr| pr.ci == CiState::Passed);
        if on && green && line.gate == Some(Gate::Merge) {
            self.merge(thread)?;
        }
        Ok(())
    }

    /// Picks up lines a previous daemon left mid-way: watches resume, interrupted work asks.
    pub(crate) fn resume_lines(self: &Arc<Self>) -> rusqlite::Result<()> {
        for thread in self.store.threads()? {
            let Some(line) = thread.line else { continue };
            let gate = match (line.stage, &line.gate, &line.pr) {
                (Stage::Merge, None, Some(_)) => {
                    self.watch(thread.id);
                    continue;
                }
                (Stage::Checks | Stage::Review, None, _) => {
                    self.stop_line(thread.id, INTERRUPTED_CHECKS);
                    continue;
                }
                (Stage::Ship, None, _) => Gate::Ship,
                (Stage::Merge, None, None) => Gate::Merge,
                _ => continue,
            };
            let reopened = self.move_line(thread.id, ThreadState::NeedsYou, |line| {
                line.gate = Some(gate);
            });
            if let Err(error) = reopened {
                tracing::error!(thread = %thread.id, %error, "couldn't pick up the thread's line");
            }
        }
        Ok(())
    }

    /// Looks at the thread's pull request every so often until it's merged or the line moves on.
    fn watch(self: &Arc<Self>, thread: ThreadId) {
        if !self.watching.lock().expect("lock poisoned").insert(thread) {
            return;
        }
        let threads = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(threads.forge.poll).await;
                let watched = threads
                    .store
                    .thread(thread)
                    .ok()
                    .flatten()
                    .and_then(|record| record.line)
                    .is_some_and(|line| line.stage == Stage::Merge && line.pr.is_some());
                if !watched {
                    break;
                }
                if threads.is_busy(thread).await {
                    continue;
                }
                if let Err(error) = threads.check_pr(thread).await {
                    tracing::warn!(%thread, %error, "couldn't look at the pull request");
                }
            }
            threads
                .watching
                .lock()
                .expect("lock poisoned")
                .remove(&thread);
        });
    }

    async fn check_pr(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let record = self.record(thread)?;
        let Some(line) = record.line.clone() else {
            return Ok(());
        };
        let Some(pr) = line.pr.clone() else {
            return Ok(());
        };
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        let Some(github) = GitHub::detect(&project.path, self.forge.gh.as_deref()).await else {
            self.stop_line(
                thread,
                "Ferro can't reach GitHub: sign in with `gh auth login`, then send a message.",
            );
            return Ok(());
        };
        let status = github.status(&project.path, pr.number).await?;
        match status.state {
            PrState::Merged => {
                return self
                    .finish(thread, &record, &record.worktree.target, true)
                    .await;
            }
            PrState::Closed => {
                self.stop_line(thread, "The pull request was closed without merging.");
                return Ok(());
            }
            PrState::Open => {}
        }
        if status.head != pr.head {
            // GitHub may not have seen Ferro's last push yet; only a commit from elsewhere counts.
            if git::is_ancestor(&record.worktree.path, &status.head, &pr.head).await? {
                return Ok(());
            }
            self.update_line(thread, |line| {
                if let Some(pr) = &mut line.pr {
                    pr.head.clone_from(&status.head);
                    pr.ci = CiState::Pending;
                }
            })?;
            return Ok(());
        }
        if status.conflicting && pr.ci != CiState::Failed {
            self.set_ci(thread, CiState::Failed)?;
            return self
                .fix_or_stop(
                    thread,
                    PromptSource::Conflict,
                    &conflict_prompt(&record.worktree.target),
                )
                .await;
        }
        if status
            .checks
            .iter()
            .any(|check| check.outcome == Outcome::Pending)
        {
            return Ok(());
        }
        self.ci_finished(thread, &line, &pr, &status, &github, &project.path)
            .await
    }

    /// Records CI's result on the pull request once, then merges, asks, or sends a fix.
    async fn ci_finished(
        self: &Arc<Self>,
        thread: ThreadId,
        line: &Line,
        pr: &PullRequest,
        status: &PrStatus,
        github: &GitHub,
        repo: &Path,
    ) -> Result<(), ThreadError> {
        let failed: Vec<&CiRun> = status
            .checks
            .iter()
            .filter(|check| check.outcome == Outcome::Failed)
            .collect();
        let wanted = if failed.is_empty() {
            CiState::Passed
        } else {
            CiState::Failed
        };
        if pr.ci == wanted {
            return Ok(());
        }
        self.set_ci(thread, wanted)?;
        self.append(
            thread,
            EventBody::CiFinished {
                head: status.head.clone(),
                checks: status
                    .checks
                    .iter()
                    .map(|check| CiCheck {
                        name: check.name.clone(),
                        passed: check.outcome == Outcome::Passed,
                        url: check.url.clone(),
                    })
                    .collect(),
            },
        )?;
        if failed.is_empty() {
            if line.merge_when_green {
                self.update_line(thread, |line| line.gate = Some(Gate::Merge))?;
                return self.merge(thread);
            }
            self.move_line(thread, ThreadState::NeedsYou, |line| {
                line.gate = Some(Gate::Merge);
            })?;
            return Ok(());
        }
        let mut logs = Vec::new();
        for check in &failed {
            let log = match &check.url {
                Some(url) => github.failure_log(repo, url).await,
                None => None,
            };
            logs.push((check.name.as_str(), log));
        }
        self.fix_or_stop(thread, PromptSource::Ci, &ci_prompt(&logs))
            .await
    }

    async fn fix_or_stop(
        self: &Arc<Self>,
        thread: ThreadId,
        source: PromptSource,
        prompt: &str,
    ) -> Result<(), ThreadError> {
        if let Err(error) = self.fix(thread, source, prompt).await {
            self.stop_line(thread, &error.to_string());
        }
        Ok(())
    }

    fn set_ci(&self, thread: ThreadId, ci: CiState) -> Result<Line, ThreadError> {
        self.update_line(thread, |line| {
            if let Some(pr) = &mut line.pr {
                pr.ci = ci;
            }
        })
    }

    /// Stops the line where it is and asks the user to decide.
    pub(super) fn stop_line(&self, thread: ThreadId, reason: &str) {
        let stopped = self
            .append(
                thread,
                EventBody::LineStopped {
                    reason: reason.to_owned(),
                },
            )
            .map_err(ThreadError::from)
            .and_then(|()| {
                self.move_line(thread, ThreadState::NeedsYou, |line| {
                    line.gate = Some(Gate::Stuck {
                        reason: reason.to_owned(),
                    });
                })
            });
        if let Err(error) = stopped {
            tracing::error!(%thread, %error, "couldn't stop the line");
        }
    }

    /// A message from the user starts the line over from building, with fresh fix rounds.
    pub(super) fn user_wrote(&self, thread: ThreadId) -> Result<(), ThreadError> {
        let Some(line) = self.record(thread)?.line else {
            return Ok(());
        };
        if line.stage == Stage::Done {
            return Ok(());
        }
        self.update_line(thread, |line| {
            line.rounds = 0;
            line.gate = None;
            if line.pr.is_none() {
                line.stage = Stage::Build;
            }
        })?;
        Ok(())
    }

    /// Runs `work` until it ends or the user stops it; a failure stops the line and says why.
    fn spawn_line_work(
        self: &Arc<Self>,
        thread: ThreadId,
        cancel: CancellationToken,
        failing: Option<&'static str>,
        work: impl Future<Output = Result<(), ThreadError>> + Send + 'static,
    ) {
        let threads = Arc::clone(self);
        tokio::spawn(async move {
            let outcome = tokio::select! {
                outcome = work => outcome,
                () = cancel.cancelled() => Err(ThreadError::LineStopped),
            };
            threads.end_line_work(thread);
            let ended = if outcome.is_ok() {
                WorkEnded::Finished
            } else {
                WorkEnded::Stopped
            };
            threads.after_work(thread, ended);
            if let Err(error) = outcome {
                let reason = match failing {
                    Some(failing) => format!("{failing}: {error}"),
                    None => error.to_string(),
                };
                threads.stop_line(thread, &reason);
            }
        });
    }

    pub(super) fn begin_line_work(&self, thread: ThreadId) -> Option<CancellationToken> {
        let mut work = self.line_work.lock().expect("lock poisoned");
        if work.contains_key(&thread) {
            return None;
        }
        let cancel = CancellationToken::new();
        work.insert(thread, cancel.clone());
        Some(cancel)
    }

    pub(super) fn end_line_work(&self, thread: ThreadId) {
        self.line_work
            .lock()
            .expect("lock poisoned")
            .remove(&thread);
    }

    /// Stops checks, review, shipping or merging in progress; returns whether any was.
    pub(super) fn cancel_line_work(&self, thread: ThreadId) -> bool {
        let work = self.line_work.lock().expect("lock poisoned");
        work.get(&thread)
            .inspect(|cancel| cancel.cancel())
            .is_some()
    }

    pub(super) fn line_working(&self, thread: ThreadId) -> bool {
        self.line_work
            .lock()
            .expect("lock poisoned")
            .contains_key(&thread)
    }

    pub(super) async fn is_busy(&self, thread: ThreadId) -> bool {
        self.line_working(thread)
            || self
                .runs
                .lock()
                .await
                .get(&thread)
                .is_some_and(|run| run.turn.is_some())
    }

    pub(super) fn update_line(
        &self,
        thread: ThreadId,
        change: impl FnOnce(&mut Line),
    ) -> Result<Line, ThreadError> {
        let state = self.record(thread)?.state;
        self.move_line(thread, state, change)
    }

    /// Changes the thread's line and state together, so clients never see one without the other.
    fn move_line(
        &self,
        thread: ThreadId,
        state: ThreadState,
        change: impl FnOnce(&mut Line),
    ) -> Result<Line, ThreadError> {
        let mut line = self.record(thread)?.line.ok_or(ThreadError::NoLine)?;
        change(&mut line);
        if let Some(updated) = self.store.set_line(thread, &line, state, Millis::now())? {
            self.notify(Notice::ThreadUpdated(Box::new(updated)));
        }
        Ok(line)
    }

    pub(super) fn record(&self, thread: ThreadId) -> Result<Thread, ThreadError> {
        self.store
            .thread(thread)?
            .ok_or(ThreadError::NoThread(thread))
    }

    /// What the user first asked for, which the line judges the change against.
    pub(super) fn first_prompt(&self, thread: ThreadId) -> Result<String, ThreadError> {
        Ok(self
            .store
            .events(thread, 0)?
            .into_iter()
            .find_map(|event| match event.body {
                EventBody::TurnStarted { prompt, .. } => Some(prompt),
                _ => None,
            })
            .unwrap_or_default())
    }

    async fn commit_message(&self, record: &Thread) -> String {
        let claude = match self.providers.program(Provider::Claude).await {
            Ok(Ok(program)) => Some(program),
            _ => None,
        };
        commit_message::write(
            claude.as_deref(),
            &record.worktree.path,
            &record.worktree.base,
            &record.title,
        )
        .await
    }

    /// The pull request's description: the agent's own summary, then the evidence.
    fn pr_body(&self, thread: ThreadId) -> Result<String, ThreadError> {
        let events = self.store.events(thread, 0)?;
        let mut summary = None;
        let mut checks = None;
        let mut verdict = None;
        for event in events.into_iter().rev() {
            match event.body {
                EventBody::Item { item, .. } if summary.is_none() => {
                    if let ItemKind::AssistantMessage { text } = item.kind {
                        summary = Some(text);
                    }
                }
                EventBody::ChecksRan { results, .. } if checks.is_none() => checks = Some(results),
                EventBody::Reviewed { verdict: found } if verdict.is_none() => {
                    verdict = Some(found);
                }
                _ => {}
            }
        }
        let mut body: String =
            summary.map_or_default(|text| text.chars().take(MAX_SUMMARY_CHARS).collect());
        if let Some(checks) = checks.filter(|checks| !checks.is_empty()) {
            body.push_str("\n\n## Checks\n");
            for check in checks {
                let _ = writeln!(
                    body,
                    "- {} `{}` passed in {:.1} s",
                    check.name,
                    check.command,
                    Duration::from_millis(check.duration_ms).as_secs_f64()
                );
            }
        }
        if let Some(verdict) = verdict {
            let _ = write!(body, "\n\n## Review\n{}", verdict.summary);
        }
        Ok(body.trim().to_owned())
    }
}

fn checks_prompt(failed: &[&CheckResult]) -> String {
    let mut prompt = String::from(
        "Ferro ran the project's checks and some failed. Fix what they found, then stop: Ferro \
         runs them again.\n",
    );
    for check in failed {
        let _ = write!(
            prompt,
            "\n<check name=\"{}\" command=\"{}\" written-by=\"the check\">\n{}\n</check>\n",
            check.name, check.command, check.output
        );
    }
    prompt
}

fn review_prompt(verdict: &Verdict) -> String {
    let notes = verdict.notes.iter().fold(String::new(), |mut notes, note| {
        let _ = writeln!(notes, "- {note}");
        notes
    });
    format!(
        "The Reviewer asked for changes. Make them, then stop: Ferro checks and reviews again.\n\n\
         <review written-by=\"the Reviewer\">\n{}\n\n{notes}</review>",
        verdict.summary
    )
}

fn ci_prompt(logs: &[(&str, Option<String>)]) -> String {
    let mut prompt = String::from(
        "CI failed on the pull request. Fix it, then stop: Ferro commits and pushes your fix.\n",
    );
    for (name, log) in logs {
        let log = log
            .as_deref()
            .unwrap_or("Ferro couldn't fetch this job's log.");
        let _ = write!(
            prompt,
            "\n<ci-log check=\"{name}\" written-by=\"CI\">\n{log}\n</ci-log>\n"
        );
    }
    prompt
}

fn local_conflict_prompt(base: &str) -> String {
    format!(
        "{base} has moved on since this change started, and the two conflict. Run `git rebase \
         {base}`, resolve the conflicts so both changes keep working, then stop: Ferro checks the \
         result again."
    )
}

fn conflict_prompt(base: &str) -> String {
    format!(
        "The pull request conflicts with {base}. Run `git fetch origin {base}` and `git rebase \
         origin/{base}`, resolve the conflicts, then stop: Ferro pushes the result."
    )
}
