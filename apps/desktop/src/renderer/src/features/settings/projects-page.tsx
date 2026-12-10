import type { Project, ProjectSetup } from '@ferro/protocol'

import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useFetched } from '@/features/daemon/use-fetched'
import { addProject, attempt, useThreads } from '@/features/threads/store'

import { Chip, Page, Row, Section } from './parts'
import { showProject, useSettings } from './store'

const LEAD =
  "Each project's details, and what it runs for agents beyond their own tools. A project's hooks, MCP servers and plugins stay off until you trust them as they are."

export function ProjectsPage() {
  const projects = useThreads((state) => state.projects)
  const chosen = useSettings((state) => state.project)
  const project = projects.find((each) => each.id === chosen) ?? projects[0]

  if (!project) {
    return (
      <Page title="Projects" lead={LEAD}>
        <Section title="No projects yet">
          <Row title="Add a git repository to start" detail="Ferro works in worktrees of it.">
            <Button variant="secondary" size="sm" onClick={() => void addProject()}>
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
      <Section title="Repository">
        <Row title="Folder">
          <span className="truncate font-mono text-[12px] text-subtle-foreground">
            {project.path}
          </span>
        </Row>
        <Row title="Default branch" detail="New worktrees start from it">
          <span className="font-mono text-[12px] text-subtle-foreground">
            {project.defaultBranch}
          </span>
        </Row>
      </Section>
      <TrustSection project={project} />
    </Page>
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
          detail="This project has no hooks, MCP servers or plugins of its own."
        />
      )
    case 'trusted':
      return (
        <Row
          title={<Chip tone="good">Trusted</Chip>}
          detail="Agents run these. If any of them changes, they stop until you trust them again."
        >
          <Button variant="secondary" size="sm" onClick={() => setTrust(false)}>
            Stop trusting
          </Button>
        </Row>
      )
    case 'review':
      return (
        <Row
          title={<Chip tone="attention">Off until you trust them</Chip>}
          detail="Agents in this project run without these, and with hooks off. Trust them only if you know what they do."
        >
          <Button size="sm" onClick={() => setTrust(true)}>
            Trust these
          </Button>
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
