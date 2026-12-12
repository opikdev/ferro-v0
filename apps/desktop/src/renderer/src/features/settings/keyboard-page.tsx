import { RotateLeft01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { useKeyOverrides, useKeymap } from '@/features/commands/use-keymap'
import { attempt } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { COMMANDS, type CommandId, formatChord } from '../../../../shared/commands'
import { boundTo, type KeyOverrides, rebind } from '../../../../shared/keymap'
import { KEY_GROUPS, NUMBERED_TABS } from './keyboard-groups'
import { Page, Row, Section } from './parts'
import { recordChord } from './record-chord'

function save(next: KeyOverrides): void {
  void attempt(() => window.ferro.keybindings.set(next))
}

function labelOf(id: CommandId): string {
  return COMMANDS[id].label.replace(/…$/, '')
}

export function KeyboardPage() {
  const keysOf = useKeymap()
  const [query, setQuery] = useState('')
  const overrides = useKeyOverrides()
  const changed = Object.keys(overrides).length > 0
  const wanted = query.trim().toLowerCase()
  const shows = (id: CommandId) =>
    wanted === '' ||
    labelOf(id).toLowerCase().includes(wanted) ||
    keysOf(id).some((keys) => formatChord(keys).toLowerCase().includes(wanted))
  const groups = KEY_GROUPS.map((group) => ({
    title: group.title,
    ids: group.ids.filter(shows),
  })).filter((group) => group.ids.length > 0)

  return (
    <Page title="Keyboard" lead="Click a shortcut and press new keys. Esc cancels, ⌫ removes it.">
      <div className="mb-6 flex items-center gap-2">
        <InputGroup className="flex-1 rounded-md border-0 bg-raised focus-within:ring-1 focus-within:ring-ring">
          <InputGroupAddon className="pl-2.5">
            <Icon icon={Search01Icon} size="sm" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Filter shortcuts"
            value={query}
            placeholder="Filter by name or keys"
            onChange={(event) => setQuery(event.target.value)}
            className="pr-2.5 pl-2!"
          />
        </InputGroup>
        {changed && (
          <Button variant="secondary" onClick={() => save({})}>
            Reset all
          </Button>
        )}
      </div>
      {groups.map((group) => (
        <Section key={group.title} title={group.title}>
          {group.ids.map((id) => (
            <KeyRow key={id} id={id} keys={keysOf(id)} own={!(id in overrides)} />
          ))}
          {group.title === 'Cards and tabs' && NUMBERED_TABS.some(shows) && (
            <Row title="Tab 1 to 8">
              <KbdGroup>
                <Kbd>{formatChord('mod+1')}</Kbd>–<Kbd>{formatChord('mod+8')}</Kbd>
              </KbdGroup>
            </Row>
          )}
        </Section>
      ))}
      {groups.length === 0 && (
        <p className="text-muted-foreground">No shortcut matches “{query.trim()}”.</p>
      )}
    </Page>
  )
}

type Editing =
  | { state: 'idle' }
  | { state: 'recording' }
  | { state: 'taken'; keys: string; by: CommandId }

function KeyRow({
  id,
  keys,
  own,
}: {
  id: CommandId
  keys: readonly string[]
  /** Whether the command has its original keys. */
  own: boolean
}) {
  const [editing, setEditing] = useState<Editing>({ state: 'idle' })
  const stop = () => setEditing({ state: 'idle' })

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (editing.state !== 'recording') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') return stop()
    if (event.key === 'Backspace' || event.key === 'Delete') {
      save(rebind(id, []))
      return stop()
    }
    const pressed = recordChord(event.nativeEvent)
    if (!pressed) return
    const by = boundTo(pressed, id)
    if (by) return setEditing({ state: 'taken', keys: pressed, by })
    save(rebind(id, [pressed]))
    stop()
  }

  if (editing.state === 'taken') {
    return (
      <Row
        title={labelOf(id)}
        detail={
          <span className="text-attention">
            {formatChord(editing.keys)} runs {labelOf(editing.by)} now
          </span>
        }
      >
        <Button variant="ghost" onClick={stop}>
          Cancel
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            save(rebind(id, [editing.keys]))
            stop()
          }}
        >
          Use here instead
        </Button>
      </Row>
    )
  }

  const recording = editing.state === 'recording'
  return (
    <Row title={labelOf(id)}>
      {!own && !recording && (
        <IconAction
          icon={RotateLeft01Icon}
          label="Use the original keys"
          onClick={() => save(rebind(id, COMMANDS[id].keys))}
        />
      )}
      <Button
        variant="ghost"
        data-key-recorder
        aria-label={
          recording ? `Press new keys for ${labelOf(id)}` : `Change keys for ${labelOf(id)}`
        }
        onClick={() => setEditing({ state: 'recording' })}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (recording) stop()
        }}
        className={cn(
          'h-7 min-w-24 justify-end px-1.5 font-normal text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring',
          recording && 'bg-hover ring-1 ring-ring',
        )}
      >
        {recording && <span className="text-[12px] text-muted-foreground">Press keys…</span>}
        {!recording && keys.length > 0 && (
          <KbdGroup>
            {keys.map((each) => (
              <Kbd key={each}>{formatChord(each)}</Kbd>
            ))}
          </KbdGroup>
        )}
        {!recording && keys.length === 0 && <span className="text-[12px] text-faint">None</span>}
      </Button>
    </Row>
  )
}
