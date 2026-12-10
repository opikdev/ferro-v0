import { NOTE_KINDS, setEnabled, usePrefs } from '@/features/notifications/store'

import { Page, Row, Section, Toggle } from './parts'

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
            <Toggle label={title} on={enabled[kind]} onChange={(on) => setEnabled(kind, on)} />
          </Row>
        ))}
      </Section>
    </Page>
  )
}
