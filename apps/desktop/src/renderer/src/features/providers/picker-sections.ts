import type { Agent, Effort, Provider, ProviderInfo, ProviderModel } from '@ferro/protocol'

import { PROVIDER_NAMES } from './names'
import type { ModelChoice } from './store'

/** A rail tab: starred pairs, the user's agents, or one provider's models. */
export type PickerTab = 'starred' | 'agents' | Provider

/** A row of the picker's list. */
export type PickerRow =
  | {
      kind: 'model'
      provider: ProviderInfo
      model: ProviderModel
      /** Set on a starred pair: the effort it was starred at. */
      starredAt?: Effort | null
    }
  | { kind: 'agent'; agent: Agent | null }
  | { kind: 'default' }

export interface PickerSection {
  /** Unique, and shown as the section's label when `label` is set. */
  value: string
  label: string | null
  /** The provider whose logo leads the label, in search results. */
  provider?: Provider
  items: PickerRow[]
}

/** The rail's tabs in order; none when there'd be only one, so the rail can go. */
export function pickerTabs({
  providers,
  agents,
  starred,
}: {
  providers: readonly ProviderInfo[]
  agents: readonly Agent[]
  starred: readonly ModelChoice[]
}): PickerTab[] {
  const tabs: PickerTab[] = [
    ...(starred.length > 0 ? (['starred'] as const) : []),
    ...(agents.length > 0 ? (['agents'] as const) : []),
    ...providers.map((each) => each.provider),
  ]
  return tabs.length > 1 ? tabs : []
}

/**
 * What the list shows: one tab's rows, or everything that matches `query`, grouped by provider
 * after the agents. A search looks at names, descriptions and provider names.
 */
export function pickerSections({
  providers,
  agents,
  starred,
  tab,
  query,
  withDefault,
}: {
  providers: readonly ProviderInfo[]
  agents: readonly Agent[]
  starred: readonly ModelChoice[]
  tab: PickerTab
  query: string
  /** Whether "Your default" is offered, for a setup that can leave the model to the user. */
  withDefault: boolean
}): PickerSection[] {
  const words = query.trim().toLowerCase()
  if (words !== '') {
    const hit = (...texts: (string | null)[]) =>
      texts.some((text) => text?.toLowerCase().includes(words) ?? false)
    const sections: PickerSection[] = [
      {
        value: 'agents',
        label: 'Agents',
        items: agents
          .filter((agent) => hit(agent.name, agent.description))
          .map((agent) => ({ kind: 'agent', agent })),
      },
      ...providers.map((provider): PickerSection => ({
        value: provider.provider,
        label: PROVIDER_NAMES[provider.provider],
        provider: provider.provider,
        items: provider.models
          .filter((model) => hit(model.name, model.description, PROVIDER_NAMES[provider.provider]))
          .map((model) => ({ kind: 'model', provider, model })),
      })),
    ]
    return sections.filter((section) => section.items.length > 0)
  }

  const fallback: PickerSection[] = withDefault
    ? [{ value: 'default', label: null, items: [{ kind: 'default' }] }]
    : []
  if (tab === 'starred') {
    return [
      {
        value: 'starred',
        label: 'Starred',
        items: starred.flatMap((star): PickerRow[] => {
          const provider = providers.find((each) => each.provider === star.provider)
          const model = provider?.models.find((each) => each.id === star.model)
          return provider && model
            ? [{ kind: 'model', provider, model, starredAt: star.effort }]
            : []
        }),
      },
    ]
  }
  if (tab === 'agents') {
    return [
      {
        value: 'agents',
        label: 'Agents',
        items: [
          { kind: 'agent', agent: null },
          ...agents.map((agent): PickerRow => ({ kind: 'agent', agent })),
        ],
      },
    ]
  }
  const provider = providers.find((each) => each.provider === tab)
  if (!provider) return fallback
  return [
    ...fallback,
    {
      value: provider.provider,
      label: PROVIDER_NAMES[provider.provider],
      items: provider.models.map((model) => ({ kind: 'model', provider, model })),
    },
  ]
}
