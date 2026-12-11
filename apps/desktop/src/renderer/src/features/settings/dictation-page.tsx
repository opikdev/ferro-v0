import type { SpeechModel } from '@ferro/protocol'

import { Button } from '@/components/ui/button'
import { useKeys } from '@/features/commands/use-keymap'
import { downloadSpeechModel, removeSpeechModel, useSpeechModel } from '@/features/dictation/store'

import { formatChord } from '../../../../shared/commands'
import { Page, Row, Section } from './parts'

const MEGABYTE = 1_000_000

export function DictationPage() {
  const model = useSpeechModel((state) => state.model)
  const [dictateKeys] = useKeys('dictate')
  const press = dictateKeys ? `press ${formatChord(dictateKeys)} or ` : 'press '
  return (
    <Page
      title="Dictation"
      lead={`Talk instead of typing: ${press}the microphone in the message box. A speech model turns what you say into text on your Mac, so your voice never leaves it.`}
    >
      <Section title="Speech model">
        {model && (
          <Row id="speech-model" title="Parakeet, English" detail={detail(model)}>
            {model.state === 'ready' && (
              <Button variant="secondary" onClick={removeSpeechModel}>
                Remove
              </Button>
            )}
            {model.state === 'missing' && (
              <Button variant="secondary" onClick={downloadSpeechModel}>
                Download
              </Button>
            )}
            {model.state === 'failed' && (
              <Button variant="secondary" onClick={downloadSpeechModel}>
                Try again
              </Button>
            )}
          </Row>
        )}
      </Section>
    </Page>
  )
}

function detail(model: SpeechModel): string {
  const size = `${Math.round(model.size / MEGABYTE)} MB`
  switch (model.state) {
    case 'ready':
      return `${size} on this Mac. Removing it frees the space; dictating again gets it back.`
    case 'missing':
      return `Not on this Mac yet: ${size}, fetched the first time you dictate.`
    case 'downloading':
      return `Downloading · ${Math.round((model.received / model.size) * 100)}% of ${size}`
    case 'failed':
      return `Couldn't download it: ${model.message}`
  }
}
