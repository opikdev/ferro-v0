/// Claude takes a message written mid-turn at its next tool call. With no tool
/// call left, it finishes the turn first and runs the message as a turn of its
/// own, even after an interrupt. Ferro shows both as one turn, so a turn's end
/// waits while a steer hasn't been echoed back, and Stop cancels the steer too.
#[derive(Debug, Default)]
pub(super) struct Steering {
    /// Uuids of steers Claude hasn't echoed back yet.
    unechoed: Vec<String>,
    stopping: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum TurnEnd {
    Ends,
    /// The user stopped the turn, which Claude reports as an error.
    Stopped,
    /// A steer Claude hasn't taken yet carries the turn on.
    Continues,
    /// The user stopped, so the steer about to run must be interrupted too. The
    /// turn ends with that run's interrupted end.
    Cancel,
}

impl Steering {
    pub(super) fn sent(&mut self, uuid: String) {
        self.unechoed.push(uuid);
    }

    pub(super) fn stop(&mut self) {
        self.stopping = true;
    }

    pub(super) fn echoed(&mut self, uuid: &str) {
        self.unechoed.retain(|sent| sent != uuid);
    }

    /// What Claude ending a turn means for Ferro's turn.
    pub(super) fn turn_ended(&mut self) -> TurnEnd {
        if self.unechoed.is_empty() {
            if std::mem::take(&mut self.stopping) {
                TurnEnd::Stopped
            } else {
                TurnEnd::Ends
            }
        } else if self.stopping {
            self.unechoed.clear();
            TurnEnd::Cancel
        } else {
            TurnEnd::Continues
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Event orders recorded from `claude` 2.x with `--replay-user-messages`.
    #[test]
    fn a_steer_taken_after_the_answer_continues_the_turn_and_stop_cancels_it() {
        // A steer Claude takes at a tool call is echoed before the turn ends.
        let mut steering = Steering::default();
        steering.sent("s1".into());
        steering.echoed("s1");
        assert_eq!(steering.turn_ended(), TurnEnd::Ends);

        // With no tool call left, the answer ends first and the steer runs after.
        steering.sent("s2".into());
        steering.echoed("prompt");
        assert_eq!(steering.turn_ended(), TurnEnd::Continues);
        steering.echoed("s2");
        assert_eq!(steering.turn_ended(), TurnEnd::Ends);

        // Stopped: the steer is cancelled and its interrupted run ends the turn,
        // whether or not Claude echoes it first.
        steering.sent("s3".into());
        steering.stop();
        assert_eq!(steering.turn_ended(), TurnEnd::Cancel);
        assert_eq!(steering.turn_ended(), TurnEnd::Stopped);

        // The next turn starts unstopped.
        steering.sent("s4".into());
        assert_eq!(steering.turn_ended(), TurnEnd::Continues);
    }

    #[test]
    fn a_stopped_turn_ends_stopped_once() {
        let mut steering = Steering::default();
        steering.stop();
        assert_eq!(steering.turn_ended(), TurnEnd::Stopped);
        assert_eq!(steering.turn_ended(), TurnEnd::Ends);
    }
}
