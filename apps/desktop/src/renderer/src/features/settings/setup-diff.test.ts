import type { ProjectSetup } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { compareSetup } from './setup-diff'

const setup = (more: Partial<ProjectSetup>): ProjectSetup => ({
  hooks: [],
  mcpServers: [],
  plugins: [],
  agents: [],
  ...more,
})

describe('compareSetup', () => {
  it('marks everything new when nothing was trusted', () => {
    const groups = compareSetup(setup({ mcpServers: [{ name: 'db', command: 'db-mcp' }] }), null)
    expect(groups).toEqual([
      {
        title: 'MCP servers',
        items: [
          {
            key: 'db',
            name: 'db',
            text: 'db-mcp',
            before: null,
            source: '.mcp.json',
            status: 'new',
          },
        ],
      },
    ])
  })

  it('tells what changed, what stayed and what went since it was trusted', () => {
    const trusted = setup({
      hooks: [
        { event: 'PreToolUse', command: 'lint' },
        { event: 'Stop', command: 'notify' },
      ],
      plugins: ['old-plugin'],
    })
    const current = setup({
      hooks: [
        { event: 'PreToolUse', command: 'lint --fix' },
        { event: 'Stop', command: 'notify' },
      ],
    })
    const statuses = compareSetup(current, trusted).map((group) => ({
      title: group.title,
      items: group.items.map((item) => [item.name, item.status, item.before]),
    }))
    expect(statuses).toEqual([
      {
        title: 'Hooks',
        items: [
          ['PreToolUse', 'changed', 'lint'],
          ['Stop', 'same', null],
        ],
      },
      { title: 'Plugins', items: [['old-plugin', 'removed', null]] },
    ])
  })
})
