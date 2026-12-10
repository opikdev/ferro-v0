import { Switch } from '@/components/ui/switch'
import { NOTE_KINDS, setEnabled, usePrefs } from '@/features/notifications/store'

import { Page, Row, Section } from './parts'

export function NotificationsPage() {
  const enabled = usePrefs((state) => state.enabled)
  return (
    <Page
      title="Notifications"
      lead="Ferro interrupts only when you need to act, and only when you aren't already looking: a banner from macOS when Ferro is in the background, a note in the corner when you're on another thread."
    >
      <Section title="Tell me when">
        {NOTE_KINDS.map(({ kind, title, detail }) => (
          <Row key={kind} title={title} detail={detail}>
            <Switch
              aria-label={title}
              checked={enabled[kind]}
              onCheckedChange={(on) => setEnabled(kind, on)}
            />
          </Row>
        ))}
      </Section>
    </Page>
  )
}
