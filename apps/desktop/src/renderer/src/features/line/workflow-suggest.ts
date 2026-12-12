import type { Suggestion } from '@/features/threads/suggestions'
import type { Suggest } from '@/features/threads/use-suggestions'

import { type ApproachInfo, APPROACHES } from './approaches'
import { chooseApproach } from './store'

/**
 * `/` also offers the workflows, ahead of `rest`'s commands. Picking one sets the composer's
 * workflow and takes what was typed out of the message.
 */
export function workflowSuggest(rest: Suggest): Suggest {
  return (token) => {
    const offer = rest(token)
    if (token.trigger !== '/') return offer
    const query = token.query.toLowerCase()
    const items = APPROACHES.filter((option) => matches(option, query)).map(workflowRow)
    if (items.length === 0) return offer
    if (offer === null) return { label: 'Workflows', items, empty: '' }
    return {
      ...offer,
      label: `Workflows and ${offer.label.toLowerCase()}`,
      items: [...items, ...offer.items],
    }
  }
}

function matches(option: ApproachInfo, query: string): boolean {
  const name = option.name.toLowerCase()
  return name.includes(query) || name.replaceAll(' ', '-').includes(query)
}

function workflowRow(option: ApproachInfo): Suggestion {
  return {
    id: `workflow:${option.id}`,
    label: option.name,
    detail: option.detail,
    icon: option.icon,
    tag: 'Workflow',
    run: () => chooseApproach(option.id),
  }
}
