//! Agents: listing and saving their files, and what one adds to a session.

use std::path::{Path, PathBuf};

use ferro_protocol::{Agent, AgentRef, AgentScope, ProjectId, SaveAgent, Thread, Trust};

use super::{ThreadError, Threads};
use crate::agents::{self, Definition};
use crate::setup;
use crate::store::StoredProject;

impl Threads {
    /// The user's own agents, then each project's.
    pub(crate) async fn agents(&self) -> Result<Vec<Agent>, ThreadError> {
        let mut all = personal(&self.personal_agents).await;
        for project in self.store.projects()? {
            all.extend(of_project(&project).await);
        }
        Ok(all)
    }

    pub(crate) async fn save_named_agent(&self, request: SaveAgent) -> Result<Agent, ThreadError> {
        let definition = checked(&request)?;
        let project = self.agents_project(request.scope, request.project)?;
        let dir = self.agents_dir(request.scope, project.as_ref());
        let existing = in_dir(&dir).await;
        let previous = request.previous.as_deref();
        let file = agents::file_name(&definition.name);
        let taken = existing.iter().any(|(path, other)| {
            Some(other.name.as_str()) != previous
                && (other.name.eq_ignore_ascii_case(&definition.name)
                    || path.file_name() == Some(file.as_ref()))
        });
        if taken {
            return Err(ThreadError::AgentNameTaken(definition.name));
        }
        let trusted = self.trusts_its_own(project.as_ref()).await;
        tokio::fs::create_dir_all(&dir).await?;
        tokio::fs::write(dir.join(&file), agents::render(&definition)).await?;
        if let Some((old, _)) = existing.iter().find(|(path, other)| {
            Some(other.name.as_str()) == previous && path.file_name() != Some(file.as_ref())
        }) {
            tokio::fs::remove_file(old).await?;
        }
        self.keep_trusted(project.as_ref(), trusted).await?;
        tracing::info!(scope = ?request.scope, "saved an agent");
        Ok(described(
            definition,
            request.scope,
            project.map(|project| project.id),
            true,
        ))
    }

    pub(crate) async fn delete_named_agent(&self, agent: AgentRef) -> Result<(), ThreadError> {
        let project = self.agents_project(agent.scope, agent.project)?;
        let dir = self.agents_dir(agent.scope, project.as_ref());
        let (path, _) = in_dir(&dir)
            .await
            .into_iter()
            .find(|(_, definition)| definition.name == agent.name)
            .ok_or_else(|| ThreadError::NoSuchAgent(agent.name.clone()))?;
        let trusted = self.trusts_its_own(project.as_ref()).await;
        tokio::fs::remove_file(path).await?;
        self.keep_trusted(project.as_ref(), trusted).await?;
        tracing::info!(scope = ?agent.scope, "deleted an agent");
        Ok(())
    }

    /// The agents a project's work can go to: its own once trusted, then the user's own
    /// that it doesn't shadow.
    pub(super) async fn roster(&self, project: ProjectId) -> Result<Vec<Agent>, ThreadError> {
        let project = self
            .store
            .project(project)?
            .ok_or(ThreadError::NoProject(project))?;
        let own = of_project(&project).await;
        let mut roster: Vec<Agent> = personal(&self.personal_agents)
            .await
            .into_iter()
            .filter(|agent| !own.iter().any(|each| each.name == agent.name))
            .collect();
        roster.extend(own.into_iter().filter(|agent| agent.usable));
        Ok(roster)
    }

    /// The agent called `name` that work in `project` can go to.
    pub(super) async fn named_agent(
        &self,
        project: ProjectId,
        name: &str,
    ) -> Result<Agent, ThreadError> {
        self.roster(project)
            .await?
            .into_iter()
            .find(|agent| agent.name == name)
            .ok_or_else(|| ThreadError::NoSuchAgent(name.to_owned()))
    }

    /// What a session for `thread` adds to what its agent is told, read as the session starts
    /// so an edit applies from the next one.
    pub(super) async fn instructions(
        &self,
        thread: &Thread,
    ) -> Result<Option<String>, ThreadError> {
        let Some(name) = &thread.agent else {
            return Ok(None);
        };
        let agent = self.named_agent(thread.project, name).await?;
        let about = if agent.description.is_empty() {
            String::new()
        } else {
            format!(", for: {}", agent.description)
        };
        Ok(Some(format!(
            "You're working as the user's agent \"{name}\"{about}. Follow the user's instructions \
             for this agent:\n\n{}",
            agent.instructions
        )))
    }

    fn agents_project(
        &self,
        scope: AgentScope,
        project: Option<ProjectId>,
    ) -> Result<Option<StoredProject>, ThreadError> {
        match (scope, project) {
            (AgentScope::Personal, _) => Ok(None),
            (AgentScope::Project, Some(id)) => Ok(Some(
                self.store.project(id)?.ok_or(ThreadError::NoProject(id))?,
            )),
            (AgentScope::Project, None) => Err(ThreadError::BadAgent("pick the project it's for")),
        }
    }

    fn agents_dir(&self, scope: AgentScope, project: Option<&StoredProject>) -> PathBuf {
        match (scope, project) {
            (AgentScope::Project, Some(project)) => project.path.join(agents::PROJECT_DIR),
            _ => self.personal_agents.clone(),
        }
    }

    /// Whether the user trusts the project's setup as it is now, or it has nothing to trust.
    async fn trusts_its_own(&self, project: Option<&StoredProject>) -> bool {
        let Some(project) = project else {
            return false;
        };
        setup::trust(
            &setup::read(&project.path).await,
            project.trusted_setup.as_ref(),
        ) != Trust::Review
    }

    /// The user's own edit to a project they trust leaves it trusted.
    async fn keep_trusted(
        &self,
        project: Option<&StoredProject>,
        trusted: bool,
    ) -> Result<(), ThreadError> {
        if let Some(project) = project
            && trusted
        {
            self.set_trust(project.id, true).await?;
        }
        Ok(())
    }
}

async fn personal(dir: &Path) -> Vec<Agent> {
    in_dir(dir)
        .await
        .into_iter()
        .map(|(_, definition)| described(definition, AgentScope::Personal, None, true))
        .collect()
}

async fn of_project(project: &StoredProject) -> Vec<Agent> {
    let usable = setup::trust(
        &setup::read(&project.path).await,
        project.trusted_setup.as_ref(),
    ) == Trust::Trusted;
    in_dir(&project.path.join(agents::PROJECT_DIR))
        .await
        .into_iter()
        .map(|(_, definition)| described(definition, AgentScope::Project, Some(project.id), usable))
        .collect()
}

/// The agents in `dir`, by file; a later file with a name already seen is left out.
async fn in_dir(dir: &Path) -> Vec<(PathBuf, Definition)> {
    let mut found: Vec<(PathBuf, Definition)> = Vec::new();
    for (path, text) in agents::files(dir).await {
        if let Some(definition) = agents::parse(&text)
            && !found.iter().any(|(_, each)| each.name == definition.name)
        {
            found.push((path, definition));
        }
    }
    found
}

fn described(
    definition: Definition,
    scope: AgentScope,
    project: Option<ProjectId>,
    usable: bool,
) -> Agent {
    Agent {
        name: definition.name,
        description: definition.description,
        instructions: definition.instructions,
        provider: definition.provider,
        model: definition.model,
        effort: definition.effort,
        color: definition.color,
        scope,
        project,
        usable,
    }
}

fn checked(request: &SaveAgent) -> Result<Definition, ThreadError> {
    let name = request
        .name
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if name.is_empty() || name.chars().count() > agents::MAX_NAME_CHARS {
        return Err(ThreadError::BadAgent("a name needs 1 to 40 characters"));
    }
    if request.description.chars().count() > agents::MAX_DESCRIPTION_CHARS {
        return Err(ThreadError::BadAgent(
            "keep when to use it under 200 characters",
        ));
    }
    if request.instructions.len() > agents::MAX_INSTRUCTIONS_BYTES {
        return Err(ThreadError::BadAgent("keep the instructions under 24 KB"));
    }
    let text = |value: &Option<String>| {
        value
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
    };
    Ok(Definition {
        name,
        description: request.description.trim().to_owned(),
        instructions: request.instructions.trim().to_owned(),
        provider: request.provider,
        // A model belongs to one agent; with no agent picked it would be read as another's.
        model: request.provider.and(text(&request.model)),
        effort: request.effort,
        color: text(&request.color),
    })
}
