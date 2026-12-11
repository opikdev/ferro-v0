//! Goals: the Planner answers each message on a goal thread by planning its tasks.

use std::sync::Arc;

use ferro_agents::{Mode, SessionParams};
use ferro_protocol::{
    EventBody, Item, ItemKind, ItemStatus, Millis, PromptSource, TaskState, Thread, ThreadId,
    ThreadState, TurnId, TurnStatus,
};

use super::{ThreadError, Threads, TurnTotals};
use crate::lifecycle::{Counter, Hold};
use crate::stations::planner;
use crate::stations::read_only::Seen;

impl Threads {
    /// Has the Planner answer the user's message on a goal: plan it, or plan it again.
    pub(super) fn plan(
        self: &Arc<Self>,
        goal: ThreadId,
        message: String,
    ) -> Result<(), ThreadError> {
        let record = self.record(goal)?;
        let cancel = self.begin_line_work(goal).ok_or(ThreadError::Busy)?;
        let turn = TurnId::new();
        let started = self
            .append(
                goal,
                EventBody::TurnStarted {
                    turn,
                    prompt: message.clone(),
                    source: PromptSource::User,
                    attachments: Vec::new(),
                },
            )
            .and_then(|()| self.set_state(goal, ThreadState::Running));
        if let Err(error) = started {
            self.end_line_work(goal);
            return Err(error.into());
        }
        let threads = Arc::clone(self);
        let began = Millis::now();
        tokio::spawn(async move {
            let _busy = Hold::new(&threads.activity, Counter::Turns);
            let outcome = tokio::select! {
                outcome = threads.run_planner(&record, turn, &message) => outcome,
                () = cancel.cancelled() => Err(ThreadError::LineStopped),
            };
            threads.end_line_work(goal);
            let ended = match outcome {
                Ok(()) => threads
                    .end_turn(
                        goal,
                        turn,
                        TurnStatus::Completed,
                        None,
                        TurnTotals::since(began),
                    )
                    .map_err(ThreadError::from)
                    .and_then(|()| threads.settle_goal(goal)),
                Err(ThreadError::LineStopped) => threads
                    .end_turn(
                        goal,
                        turn,
                        TurnStatus::Interrupted,
                        None,
                        TurnTotals::since(began),
                    )
                    .map_err(ThreadError::from),
                Err(error) => threads
                    .end_turn(
                        goal,
                        turn,
                        TurnStatus::Failed,
                        Some(error.to_string()),
                        TurnTotals::since(began),
                    )
                    .map_err(ThreadError::from),
            };
            if let Err(error) = ended {
                tracing::error!(%goal, %error, "couldn't end the Planner's turn");
            }
        });
        Ok(())
    }

    async fn run_planner(
        &self,
        goal: &Thread,
        turn: TurnId,
        message: &str,
    ) -> Result<(), ThreadError> {
        let first = self.first_prompt(goal.id)?;
        let replanning = self
            .store
            .events(goal.id, 0)?
            .iter()
            .filter(|event| matches!(event.body, EventBody::TurnStarted { .. }))
            .count()
            > 1;
        let kept: Vec<String> = self
            .store
            .tasks()?
            .into_iter()
            .filter(|task| task.goal == goal.id && task.state != TaskState::Draft)
            .map(|task| task.title)
            .collect();
        let params = SessionParams {
            program: self.agents.program(goal.runtime).await??,
            cwd: goal.worktree.path.clone(),
            mode: Mode::Plan,
            model: goal.model.clone(),
            effort: goal.effort,
            resume: None,
            untrusted: self.untrusted(goal.project, &goal.worktree.path).await?,
            readable: Vec::new(),
        };
        let request = planner::Request {
            goal: &first,
            follow_up: replanning.then_some(message),
            kept: &kept,
        };
        let plan = planner::plan(goal.runtime, params, &request, |seen| {
            let item = match seen {
                Seen::Item(item) => item,
                Seen::Spent(micros) => return self.record_spend(goal.id, micros),
            };
            // Its reading shows as steps; its answer is the plan, shown below as tasks.
            if matches!(item.kind, ItemKind::Tool(_) | ItemKind::Reasoning { .. })
                && let Err(error) = self.append(
                    goal.id,
                    EventBody::Item {
                        turn,
                        item: item.clone(),
                    },
                )
            {
                tracing::warn!(goal = %goal.id, %error, "couldn't record the Planner's step");
            }
        })
        .await?;
        self.append(
            goal.id,
            EventBody::Item {
                turn,
                item: Item {
                    id: format!("plan-{turn}"),
                    status: ItemStatus::Done,
                    kind: ItemKind::AssistantMessage { text: plan.summary },
                },
            },
        )?;
        self.replace_drafts(goal, plan.tasks)?;
        Ok(())
    }
}
