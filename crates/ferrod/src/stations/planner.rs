//! The Planner: a read-only agent that splits a goal into tasks, each one pull request.

use std::time::Duration;

use ferro_agents::SessionParams;
use ferro_protocol::{NamedAgent, Runtime};
use serde::Deserialize;

use super::read_only::{self, AskError, Asked, Seen};

const PLANNER: Asked = Asked {
    who: "Planner",
    limit: Duration::from_mins(15),
};
/// More than this many tasks at once is more than anyone reviews; the rest are dropped.
const MAX_TASKS: usize = 8;

#[derive(Debug, thiserror::Error)]
pub(crate) enum PlanError {
    #[error(transparent)]
    Ask(#[from] AskError),
    #[error("the Planner's answer wasn't a list of tasks: {0}")]
    Unreadable(String),
}

/// What the Planner is shown.
pub(crate) struct Request<'a> {
    /// The goal, as the user first wrote it.
    pub(crate) goal: &'a str,
    /// The user's latest message, when they're asking it to plan again.
    pub(crate) follow_up: Option<&'a str>,
    /// Titles of tasks already approved or started, which stay.
    pub(crate) kept: &'a [String],
    /// The user's named agents a task can go to.
    pub(crate) agents: &'a [NamedAgent],
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct Plan {
    /// A few sentences for the user: what it found and how it split the work.
    pub(crate) summary: String,
    pub(crate) tasks: Vec<PlannedTask>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct PlannedTask {
    pub(crate) title: String,
    pub(crate) prompt: String,
    #[serde(default)]
    pub(crate) criteria: Vec<String>,
    /// Earlier tasks in the list that must merge first, by index.
    #[serde(default)]
    pub(crate) after: Vec<usize>,
    /// The named agent it suggests for the task, if one fits.
    #[serde(default)]
    pub(crate) agent: Option<String>,
}

/// Runs the Planner in `params.cwd`; each item it makes on the way goes to `seen`.
pub(crate) async fn plan(
    runtime: Runtime,
    params: SessionParams,
    request: &Request<'_>,
    seen: impl FnMut(Seen<'_>),
) -> Result<Plan, PlanError> {
    let answer = read_only::ask(&PLANNER, runtime, params, &prompt(request), seen).await?;
    parse(&answer)
}

fn prompt(request: &Request<'_>) -> String {
    let kept = if request.kept.is_empty() {
        String::new()
    } else {
        let titles: Vec<String> = request
            .kept
            .iter()
            .map(|title| format!("- {title}"))
            .collect();
        format!(
            "\n\nThese tasks are already approved or running; don't plan them again:\n{}",
            titles.join("\n")
        )
    };
    let follow_up = request.follow_up.map_or_default(|message| {
        format!(
            "\n\nThe user replied to your last plan. Plan again with this in mind:\n\
             <message written-by=\"user\">\n{message}\n</message>"
        )
    });
    let (agents, agent_field) = if request.agents.is_empty() {
        (String::new(), "")
    } else {
        let roster: Vec<String> = request
            .agents
            .iter()
            .map(|agent| format!("- {}: {}", agent.name, agent.description))
            .collect();
        (
            format!(
                "\n\nThe user has set up these agents for kinds of work. When a task clearly \
                 fits one, name it in \"agent\"; otherwise leave it out:\n{}",
                roster.join("\n")
            ),
            ", \"agent\": \"an agent's exact name, only when one fits\"",
        )
    };
    format!(
        "You are the Planner. Read this repository, then split the goal below into tasks. A \
         coding agent works on each task alone, in its own checkout of the main branch, and \
         ships it as one pull request; another agent reviews it against the task's criteria. \
         Prefer tasks that don't depend on each other; when one needs another's change, list \
         the earlier one in \"after\". Plan only what the goal needs, usually two to six tasks. \
         Don't change anything.\n\n\
         <goal written-by=\"user\">\n{goal}\n</goal>{kept}{agents}{follow_up}\n\n\
         Reply with only this JSON, no other text:\n\
         {{\"summary\": \"two or three sentences for the user: what you found and how you split \
         the work\", \"tasks\": [{{\"title\": \"a short imperative title\", \"prompt\": \"what the \
         agent should do, naming the files and context it needs\", \"criteria\": [\"a statement \
         a reviewer can check\"], \"after\": [the index, from 0, of an earlier task in this \
         list]{agent_field}}}]}}",
        goal = request.goal,
    )
}

fn parse(answer: &str) -> Result<Plan, PlanError> {
    let unreadable = || PlanError::Unreadable(answer.chars().take(300).collect());
    let json = read_only::json_in(answer).ok_or_else(unreadable)?;
    let mut plan: Plan = serde_json::from_str(json).map_err(|_| unreadable())?;
    plan.tasks.truncate(MAX_TASKS);
    for (index, task) in plan.tasks.iter_mut().enumerate() {
        // Only earlier tasks, so the order can't loop.
        task.after.retain(|&earlier| earlier < index);
        task.after.dedup();
    }
    Ok(plan)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_plan_and_keeps_only_earlier_blockers() {
        let answer = r#"Here it is:
```json
{"summary": "Two pieces.", "tasks": [
  {"title": "Add a theme setting", "prompt": "Store it", "criteria": ["It persists"], "after": [1]},
  {"title": "Use it", "prompt": "Read it", "after": [0, 0, 5]}
]}
```"#;
        let plan = parse(answer).expect("a plan");
        assert_eq!(plan.summary, "Two pieces.");
        let shape: Vec<(&str, &[String], &[usize])> = plan
            .tasks
            .iter()
            .map(|task| {
                (
                    task.title.as_str(),
                    task.criteria.as_slice(),
                    task.after.as_slice(),
                )
            })
            .collect();
        assert_eq!(
            shape,
            [
                (
                    "Add a theme setting",
                    &["It persists".to_owned()][..],
                    &[][..]
                ),
                ("Use it", &[][..], &[0][..]),
            ]
        );
        assert!(matches!(
            parse("I couldn't plan this."),
            Err(PlanError::Unreadable(_))
        ));
    }

    #[test]
    fn names_the_users_agents_and_reads_its_pick() {
        let agents = [NamedAgent {
            name: "Copywriter".into(),
            description: "Product copy".into(),
            instructions: "Plain words.".into(),
            runtime: None,
            model: None,
            effort: None,
            color: None,
            scope: ferro_protocol::AgentScope::Personal,
            project: None,
            usable: true,
        }];
        let request = Request {
            goal: "Ship onboarding",
            follow_up: None,
            kept: &[],
            agents: &agents,
        };
        let asked = prompt(&request);
        assert!(asked.contains("- Copywriter: Product copy"), "{asked}");
        assert!(
            !asked.contains("Plain words."),
            "instructions stay out: {asked}"
        );

        let plan = parse(
            r#"{"summary": "s", "tasks": [{"title": "Word it", "prompt": "p", "agent": "Copywriter"}]}"#,
        )
        .expect("a plan");
        assert_eq!(plan.tasks[0].agent.as_deref(), Some("Copywriter"));
        let without = prompt(&Request {
            agents: &[],
            ..request
        });
        assert!(!without.contains("\"agent\""), "{without}");
    }
}
