import { Kbd, KbdGroup } from '@/components/ui/kbd'

import { COMMANDS, formatChord } from '../../../../shared/commands'
import { Page, Row, Section } from './parts'

const BOUND = Object.values(COMMANDS).filter((command) => command.keys.length > 0)

export function KeyboardPage() {
  return (
    <Page title="Keyboard" lead="The keys that work everywhere. ⌘K finds the rest.">
      <Section title="Everywhere">
        {BOUND.map((command) => (
          <Row key={command.label} title={command.label.replace(/…$/, '')}>
            <KbdGroup>
              {command.keys.map((keys) => (
                <Kbd key={keys}>{formatChord(keys)}</Kbd>
              ))}
            </KbdGroup>
          </Row>
        ))}
      </Section>
    </Page>
  )
}
