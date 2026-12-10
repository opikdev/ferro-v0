import { Kbd, Page, Row, Section } from './parts'

export const SHORTCUTS: readonly { action: string; keys: string }[] = [
  { action: 'Command palette', keys: '⌘K' },
  { action: 'New thread', keys: '⌘N' },
  { action: 'Settings', keys: '⌘,' },
  { action: 'Next thread that needs you', keys: '⌘J' },
]

export function KeyboardPage() {
  return (
    <Page title="Keyboard" lead="The keys that work everywhere. ⌘K finds the rest.">
      <Section title="Everywhere">
        {SHORTCUTS.map(({ action, keys }) => (
          <Row key={action} title={action}>
            <Kbd>{keys}</Kbd>
          </Row>
        ))}
      </Section>
    </Page>
  )
}
