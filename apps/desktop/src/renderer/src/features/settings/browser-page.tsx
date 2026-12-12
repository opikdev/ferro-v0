import { useRef, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { clearBrowserData, setSearchEngine, useBrowserPrefs } from '@/features/preview/prefs'

import { SEARCH_ENGINES } from '../../../../shared/preview'
import { Choice, Page, Row, Section } from './parts'

const ENGINES = SEARCH_ENGINES.map(({ id, name }) => ({ value: id, label: name }))

export function BrowserPage() {
  const engine = useBrowserPrefs((prefs) => prefs.searchEngine)
  return (
    <Page
      title="Browser"
      lead="The Browser card opens the thread's dev server, or any site. Every card shares one session, so a site you sign in to stays signed in across projects."
    >
      <Section title="Address field">
        <Row
          id="search-engine"
          title="Search engine"
          detail="Words typed in the address field are searched for here."
        >
          <Choice
            label="Search engine"
            value={engine}
            options={ENGINES}
            onChange={setSearchEngine}
          />
        </Row>
      </Section>
      <Section title="Privacy">
        <ClearDataRow />
      </Section>
    </Page>
  )
}

function ClearDataRow() {
  const [open, setOpen] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <Row
      id="browser-data"
      title="Cookies and storage"
      detail="Signs you out of every site in the Browser and empties its cache."
    >
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Clear…
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent initialFocus={cancel}>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear every site’s cookies and storage?</AlertDialogTitle>
            <AlertDialogDescription>
              You’ll be signed out of every site in the Browser, and pages reload from scratch. This
              can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancel}>Keep them</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setOpen(false)
                void clearBrowserData()
              }}
            >
              Clear cookies and storage
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Row>
  )
}
