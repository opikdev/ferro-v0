import type { Project } from '@ferro/protocol'
import { Add01Icon, ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { locateProject, openAddProject, startGit } from '@/features/projects/store'
import { InstallGitButton, useGitInstalled } from '@/features/setup/steps'
import { ownProjects } from '@/features/threads/compose-project'
import { ProjectTile } from '@/features/threads/project-tile'
import { attempt, useThreads } from '@/features/threads/store'

import { CommitterRow } from './committer-row'
import { Page, Row, Section } from './parts'
import { ProjectConfigSections } from './project-config'
import { ProjectIdentity, RemoveProjectDialog } from './project-identity'
import { showProject, useSettings } from './store'
import { TrustReviewDialog } from './trust-review'

export function ProjectsPage() {
  const projects = ownProjects(useThreads((state) => state.projects))
  const chosen = useSettings((state) => state.project)
  const project = projects.find((each) => each.id === chosen) ?? projects[0]

  if (!project) {
    return (
      <Page title="Projects">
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
    <Page title="Projects">
      <ProjectIdentity project={project}>
        <ProjectSwitcher projects={projects} current={project} />
      </ProjectIdentity>
      {project.defaultBranch !== null && !project.missing && (
        <ProjectConfigSections key={project.id} project={project} />
      )}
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
          <PlainFolderRow project={project} />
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

/** Every project, to show another; adding one is last. */
function ProjectSwitcher({
  projects,
  current,
}: {
  projects: readonly Project[]
  current: Project
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="secondary">
            {projects.length > 1 ? 'Other projects' : 'Projects'}
            <Icon icon={ArrowDown01Icon} />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuRadioGroup value={current.id} onValueChange={(id: string) => showProject(id)}>
          {projects.map((each) => (
            <DropdownMenuRadioItem key={each.id} value={each.id} closeOnClick>
              <ProjectTile project={each} small />
              <span className="truncate">{each.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => openAddProject()}>
          <Icon icon={Add01Icon} />
          Add project…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RemoveSection({ project }: { project: Project }) {
  const [removing, setRemoving] = useState(false)
  return (
    <Section title="Remove">
      <Row
        id="remove-project"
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

/** Whether the project's own setup runs, and a full look at it. */
function TrustSection({ project }: { project: Project }) {
  const [reviewing, setReviewing] = useState(false)
  const review = (
    <Button variant="secondary" onClick={() => setReviewing(true)}>
      Review…
    </Button>
  )
  return (
    <Section title="What it runs">
      {project.trust === 'notNeeded' && (
        <Row
          id="trust"
          title="Nothing to trust"
          detail="This project has no hooks, MCP servers, plugins, agents or commands of its own."
        />
      )}
      {project.trust === 'trusted' && (
        <Row
          id="trust"
          title={<Badge tone="progress">Trusted</Badge>}
          detail="Its hooks, MCP servers, plugins, agents and commands run. If any changes, they stop until you trust them again."
        >
          {review}
        </Row>
      )}
      {project.trust === 'review' && (
        <Row
          id="trust"
          title={<Badge tone="attention">Off until you trust them</Badge>}
          detail="Its hooks, MCP servers, plugins, agents and commands don't run yet. Look at what they do first."
        >
          {review}
          <Button
            onClick={() =>
              void attempt(() =>
                window.ferro.request('project.setTrust', { project: project.id, trusted: true }),
              )
            }
          >
            Trust these
          </Button>
        </Row>
      )}
      <TrustReviewDialog project={project} open={reviewing} onOpenChange={setReviewing} />
    </Section>
  )
}

/** A project outside git, which can start it here once git is installed. */
function PlainFolderRow({ project }: { project: Project }) {
  const git = useGitInstalled()
  return (
    <Row
      title="Not a git repository"
      detail={
        git
          ? 'Threads work in the folder itself, one at a time. With git, each gets its own worktree.'
          : "Threads work in the folder itself, one at a time. Git gives each its own copy; it comes with Apple's developer tools."
      }
    >
      {!project.missing &&
        (git ? (
          <Button variant="secondary" onClick={() => void startGit(project.id)}>
            Start git here
          </Button>
        ) : (
          <InstallGitButton />
        ))}
    </Row>
  )
}
