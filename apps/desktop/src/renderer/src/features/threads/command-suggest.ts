import type { AgentCommand, ProjectId, Provider } from '@ferro/protocol'

import { type Fetched, useFetched } from '@/features/daemon/use-fetched'

import { type DraftKey, useDraft } from './drafts'
import { rankCommands } from './mentions'
import type { Suggestion } from './suggestions'
import type { Suggest } from './use-suggestions'

/**
 * What `provider` offers in `project`, fetched only once the message starts with `/`: listing
 * starts the agent's CLI, which nothing else in the composer needs.
 */
export function useCommands(
  project: ProjectId | null,
  provider: Provider,
  draft: DraftKey,
): Fetched<AgentCommand[]> | null {
  const wanted = useDraft(draft).startsWith('/')
  const key = project && wanted ? `${project}/${provider}` : null
  const fetched = useFetched(
    key,
    () => window.ferro.request('project.commands', { project: project ?? '', provider }),
    0,
  )
  return key ? fetched : null
}

/** `/` offers the agent's commands and skills; other triggers fall to `rest`. */
export function commandSuggest(commands: Fetched<AgentCommand[]> | null, rest?: Suggest): Suggest {
  return (token) => {
    if (token.trigger !== '/') return rest?.(token) ?? null
    if (!commands || commands.state === 'loading') {
      return { label: 'Commands', items: [], empty: 'Loading commands…' }
    }
    if (commands.state === 'failed') {
      return { label: 'Commands', items: [], empty: commands.message }
    }
    return {
      label: 'Commands',
      items: rankCommands(commands.value, token.query).map(commandRow),
      empty: 'No command matches.',
    }
  }
}

function commandRow(command: AgentCommand): Suggestion {
  return {
    id: command.text,
    label: command.text,
    ...(command.hint && { hint: command.hint }),
    ...(command.description && { detail: command.description }),
    insert: command.text,
  }
}
