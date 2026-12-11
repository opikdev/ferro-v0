import type { Project, ProjectSetup } from '@ferro/protocol'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useFetched } from '@/features/daemon/use-fetched'
import { locateProject, openAddProject, startGit } from '@/features/projects/store'
import { attempt, useThreads } from '@/features/threads/store'

import { CommitterRow } from './committer-row'
import { Page, Row, Section } from './parts'
import { ProjectIdentity, RemoveProjectDialog } from './project-identity'
import { showProject, useSettings } from './store'

const LEAD =
  "Each project's details, and what it runs for agents beyond their own tools. A project's hooks, MCP servers, plugins and named agents stay off until you trust them as they are."

export function ProjectsPage() {
  const projects = useThreads((state) => state.projects)
  const chosen = useSettings((state) => state.project)
  const project = projects.find((each) => each.id === chosen) ?? projects[0]

  if (!project) {
    return (
      <Page title="Projects" lead={LEAD}>
        <Section title="No projects yet">
          <Row title="Add a folder or repository to start" detail="Ferro works in worktrees of it.">
            <Button variant="secondary" onClick={() => openAddProject()}>
              Add project
            </Button>
          </Row>
        </Section>
      </Page>
    )
  }
  return (
    <Page title="Projects" lead={LEAD}>
      {projects.length > 1 && (
        <Segmented
          label="Project"
          value={project.id}
          options={projects.map((each) => ({ value: each.id, label: each.name }))}
          onChange={showProject}
          className="mb-5"
        />
      )}
      <ProjectIdentity key={project.id} project={project} />
      <Section title="Repository">
        {project.missing ? (
          <Row
            title={<Badge tone="attention">Folder not found</Badge>}
            detail={`Nothing is at ${project.path} any more. Point Ferro at where it went, or remove the project.`}
          >
            <Button onClick={() => void locateProject(project.id)}>Locate…</Button>
          </Row>
        ) : (
          <Row title="Folder">
            <span className="truncate font-mono text-[12px] text-subtle-foreground">
              {project.path}
            </span>
            <Button variant="ghost" onClick={() => void window.ferro.revealPath(project.path)}>
              Reveal in Finder
            </Button>
          </Row>
        )}
        {project.defaultBranch === null ? (
          <Row
            title="Not a git repository"
            detail="Threads work in the folder itself, one at a time. With git, each gets its own worktree."
          >
            {!project.missing && (
              <Button variant="secondary" onClick={() => void startGit(project.id)}>
                Start git here
              </Button>
            )}
          </Row>
        ) : (
          <>
            <Row title="Default branch" detail="New worktrees start from it">
              <span className="font-mono text-[12px] text-subtle-foreground">
                {project.defaultBranch}
              </span>
            </Row>
            {!project.missing && <CommitterRow project={project} />}
          </>
        )}
      </Section>
      {!project.missing && <TrustSection project={project} />}
      <RemoveSection project={project} />
    </Page>
  )
}

function RemoveSection({ project }: { project: Project }) {
  const [removing, setRemoving] = useState(false)
  return (
    <Section title="Remove">
      <Row
        title="Remove from Ferro"
        detail="Archives its threads and keeps the folder. Adding the folder again brings them back."
      >
        <Button variant="secondary" onClick={() => setRemoving(true)}>
          Remove project…
        </Button>
      </Row>
      <RemoveProjectDialog project={project} open={removing} onOpenChange={setRemoving} />
    </Section>
  )
}

function TrustSection({ project }: { project: Project }) {
  const setup = useFetched(
    project.id,
    () => window.ferro.request('project.setup', { project: project.id }),
    // A trust change is the moment its setup is read again.
    project.trust === 'trusted' ? 1 : 0,
  )
  if (setup.state !== 'ready') return null
  return (
    <Section title="What it runs">
      <TrustRow project={project} />
      <SetupRows setup={setup.value} />
    </Section>
  )
}

export function TrustRow({ project }: { project: Project }) {
  const setTrust = (trusted: boolean) =>
    void attempt(() => window.ferro.request('project.setTrust', { project: project.id, trusted }))
  switch (project.trust) {
    case 'notNeeded':
      return (
        <Row
          title="Nothing to trust"
          detail="This project has no hooks, MCP servers, plugins or named agents of its own."
        />
      )
    case 'trusted':
      return (
        <Row
          title={<Badge tone="progress">Trusted</Badge>}
          detail="Agents run these. If any of them changes, they stop until you trust them again."
        >
          <Button variant="secondary" onClick={() => setTrust(false)}>
            Stop trusting
          </Button>
        </Row>
      )
    case 'review':
      return (
        <Row
          title={<Badge tone="attention">Off until you trust them</Badge>}
          detail="Agents in this project run without these, and with hooks off. Trust them only if you know what they do."
        >
          <Button onClick={() => setTrust(true)}>Trust these</Button>
        </Row>
      )
  }
}

export function SetupRows({ setup }: { setup: ProjectSetup }) {
  return (
    <>
      {setup.hooks.map((hook) => (
        <Row key={`${hook.event}:${hook.command}`} title={`Hook · ${hook.event}`}>
          <Code>{hook.command}</Code>
        </Row>
      ))}
      {setup.mcpServers.map((server) => (
        <Row key={server.name} title={`MCP server · ${server.name}`}>
          <Code>{server.command}</Code>
        </Row>
      ))}
      {setup.plugins.map((plugin) => (
        <Row key={plugin} title="Plugin">
          <Code>{plugin}</Code>
        </Row>
      ))}
      {setup.agents.map((agent) => (
        <Row key={agent.path} title={`Named agent · ${agent.path}`}>
          <Code>{agent.text}</Code>
        </Row>
      ))}
    </>
  )
}

function Code({ children }: { children: string }) {
  return (
    <code
      className="max-w-[60%] truncate font-mono text-[12px] text-subtle-foreground"
      title={children}
    >
      {children}
    </code>
  )
}
