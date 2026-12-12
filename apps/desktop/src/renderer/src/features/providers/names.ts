import type { ProviderModel, Effort, Provider } from '@ferro/protocol'

export const PROVIDER_NAMES: Record<Provider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
}

/**
 * What threads call whoever does the work. Buttons and status lines never name a provider or a
 * model, so they read the same whichever provider runs the thread.
 */
export const AGENT_ROLE = 'Agent'

/** Who answers on a goal: Ferro's read-only Planner, on the goal's agent. */
export const PLANNER_ROLE = 'Planner'

export const EFFORT_NAMES: Record<Effort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
}

/** What each level means for the work, under the effort slider. */
export const EFFORT_HINTS: Record<Effort, string> = {
  low: 'Quick answers for simple changes.',
  medium: 'Balanced speed and care.',
  high: 'Thinks longer on harder problems.',
  xhigh: 'For tricky bugs and large refactors. Slower.',
  max: 'Thinks as long as it needs. Slowest and costliest.',
}

/** Claude's model ids read as a family and a version: `claude-opus-5-5` is Opus 5.5. */
const CLAUDE_ID = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/

/**
 * A model's name as people say it: the provider's own name for it when listed, else one made
 * from a Claude id, else the id as the provider gave it.
 */
export function modelName(id: string, models: readonly ProviderModel[]): string {
  const listed = models.find((model) => model.id === id)
  if (listed) return listed.name
  const claude = CLAUDE_ID.exec(id)
  if (!claude) return id
  const [, family = '', major, minor] = claude
  const version = minor === undefined ? major : `${major}.${minor}`
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`
}
