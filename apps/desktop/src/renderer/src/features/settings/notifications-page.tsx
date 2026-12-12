import { PlayIcon } from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  muteForAnHour,
  NOTE_KINDS,
  playTone,
  setDelivery,
  setTone,
  unmute,
  useNotePrefs,
} from '@/features/notifications/store'

import { DELIVERIES, type Delivery, isMuted, TONES, type Tone } from '../../../../shared/notes'
import { Page, Row, Section } from './parts'

/** The tones are macOS system sounds; elsewhere a banner keeps the system's own. */
const SOUNDS = navigator.userAgent.includes('Mac')

export function NotificationsPage() {
  const { delivery, tone } = useNotePrefs()
  return (
    <Page
      title="Notifications"
      lead="Only when you need to act and aren't already looking: a banner while Ferro is in the background, a note in the corner while you're on another thread."
    >
      <MuteRow />
      <Section title="Tell me when">
        {NOTE_KINDS.map(({ kind, title, detail }) => (
          <Row key={kind} title={title} detail={detail}>
            <Choice
              label={title}
              value={delivery[kind]}
              options={DELIVERIES.filter((each) => SOUNDS || each.value !== 'bannerAndSound')}
              onChange={(value: Delivery) => setDelivery(kind, value)}
            />
          </Row>
        ))}
      </Section>
      {SOUNDS && (
        <Section title="Sound">
          <Row title="Tone" detail="Plays with a banner set to sound. Focus modes silence it.">
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Play ${tone}`}
                onClick={() => playTone(tone)}
              >
                <Icon icon={PlayIcon} />
              </Button>
              <Choice
                label="Tone"
                value={tone}
                options={TONES.map((each) => ({ value: each, label: each }))}
                onChange={(value: Tone) => setTone(value)}
              />
            </div>
          </Row>
        </Section>
      )}
    </Page>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <Select
      value={value}
      items={options}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next)
        if (chosen) onChange(chosen.value)
      }}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Mutes everything for an hour; once muted, says until when, with a way back. */
function MuteRow() {
  const prefs = useNotePrefs()
  const [now, setNow] = useState(Date.now)
  const until = isMuted(prefs, now) ? prefs.mutedUntil : null
  useEffect(() => {
    if (until === null) return
    const timer = setTimeout(() => setNow(Date.now()), until - Date.now())
    return () => clearTimeout(timer)
  }, [until])

  return (
    <Section title="Mute">
      {until === null ? (
        <Row title="Mute for an hour" detail="No banners, sounds or notes until it ends">
          <Button
            variant="secondary"
            onClick={() => {
              muteForAnHour()
              setNow(Date.now())
            }}
          >
            Mute
          </Button>
        </Row>
      ) : (
        <Row
          title={`Muted until ${new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
          detail="Threads still wait for you in the sidebar"
        >
          <Button variant="secondary" onClick={unmute}>
            Unmute
          </Button>
        </Row>
      )}
    </Section>
  )
}
