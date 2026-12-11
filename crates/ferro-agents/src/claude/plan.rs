use std::collections::HashMap;

use serde_json::Value;

use ferro_protocol::{PlanStep, StepStatus};

/// Claude's plan, kept from its task tools. `TaskCreate` adds one step and `TaskUpdate` changes
/// one, so the whole list lives here and goes out each time it changes, as `TodoWrite`'s did.
#[derive(Debug, Default)]
pub(super) struct Plan {
    steps: Vec<Step>,
    /// Steps whose id Claude hasn't given yet, by the tool call that created them.
    unnamed: HashMap<String, usize>,
}

#[derive(Debug)]
struct Step {
    /// Claude's task id, which only its tool result carries.
    id: Option<String>,
    text: String,
    status: StepStatus,
}

impl Plan {
    /// Adds the step a `TaskCreate` call names; returns the plan to show.
    pub(super) fn create(&mut self, call: &str, input: &Value) -> Vec<PlanStep> {
        self.unnamed.insert(call.to_string(), self.steps.len());
        self.steps.push(Step {
            id: None,
            text: text(input, "subject").to_string(),
            status: StepStatus::Pending,
        });
        self.shown()
    }

    /// Learns the id Claude gave the step a `TaskCreate` call made.
    pub(super) fn created(&mut self, call: &str, result: &Value) {
        let Some(index) = self.unnamed.remove(call) else {
            return;
        };
        let id = result.pointer("/task/id").and_then(Value::as_str);
        if let (Some(step), Some(id)) = (self.steps.get_mut(index), id) {
            step.id = Some(id.to_string());
        }
    }

    /// Applies a `TaskUpdate` call; returns the plan to show if it changed.
    pub(super) fn update(&mut self, input: &Value) -> Option<Vec<PlanStep>> {
        let id = text(input, "taskId");
        let index = self
            .steps
            .iter()
            .position(|step| step.id.as_deref() == Some(id))?;
        match text(input, "status") {
            "deleted" => {
                self.steps.remove(index);
                for waiting in self.unnamed.values_mut() {
                    if *waiting > index {
                        *waiting -= 1;
                    }
                }
            }
            status => {
                let step = &mut self.steps[index];
                step.status = match status {
                    "completed" => StepStatus::Done,
                    "in_progress" => StepStatus::Active,
                    "pending" => StepStatus::Pending,
                    _ => step.status,
                };
                let subject = text(input, "subject");
                if !subject.is_empty() {
                    step.text = subject.to_string();
                }
            }
        }
        Some(self.shown())
    }

    fn shown(&self) -> Vec<PlanStep> {
        self.steps
            .iter()
            .map(|step| PlanStep {
                text: step.text.clone(),
                status: step.status,
            })
            .collect()
    }
}

fn text<'a>(input: &'a Value, key: &str) -> &'a str {
    input.get(key).and_then(Value::as_str).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn statuses(steps: &[PlanStep]) -> Vec<(&str, StepStatus)> {
        steps
            .iter()
            .map(|step| (step.text.as_str(), step.status))
            .collect()
    }

    #[test]
    fn created_steps_are_updated_by_the_id_claude_gives_them() {
        let mut plan = Plan::default();
        plan.create("call-1", &json!({ "subject": "Write hello" }));
        plan.create("call-2", &json!({ "subject": "Test hello" }));
        plan.created("call-1", &json!({ "task": { "id": "1" } }));
        plan.created("call-2", &json!({ "task": { "id": "2" } }));

        let steps = plan
            .update(&json!({ "taskId": "2", "status": "in_progress" }))
            .expect("a known step changes the plan");
        assert_eq!(
            statuses(&steps),
            [
                ("Write hello", StepStatus::Pending),
                ("Test hello", StepStatus::Active)
            ]
        );

        let steps = plan
            .update(&json!({ "taskId": "1", "status": "deleted" }))
            .expect("a deleted step changes the plan");
        assert_eq!(statuses(&steps), [("Test hello", StepStatus::Active)]);
    }

    #[test]
    fn an_update_for_a_step_it_never_saw_changes_nothing() {
        let mut plan = Plan::default();
        plan.create("call-1", &json!({ "subject": "Write hello" }));
        assert!(
            plan.update(&json!({ "taskId": "1", "status": "completed" }))
                .is_none(),
            "the step has no id until its result arrives"
        );
        assert!(
            plan.update(&json!({ "taskId": "7", "status": "completed" }))
                .is_none()
        );
    }
}
