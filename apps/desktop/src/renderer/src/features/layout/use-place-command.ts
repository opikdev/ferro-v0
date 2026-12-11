import { type RefObject, useEffect, useRef } from 'react'

import { registerCommand } from '@/features/commands/registry'

import type { CommandId } from '../../../../shared/commands'
import { isHere, type Place, usePlace } from './place'

/** Whether keys meant for a view should go to it: focus is in it, or the user is in its tab. */
function focusedIn(root: HTMLElement | null, place: Place | null): boolean {
  return Boolean(root?.contains(document.activeElement)) || isHere(place)
}

/** Runs `run` for command `id` while the view in `root` has focus and `when` holds. */
export function usePlaceCommand(
  id: CommandId,
  root: RefObject<HTMLElement | null>,
  run: () => void,
  when: () => boolean = () => true,
): void {
  const place = usePlace()
  const latest = useRef({ run, when, place })
  useEffect(() => {
    latest.current = { run, when, place }
  })
  useEffect(
    () =>
      registerCommand(id, {
        run: () => latest.current.run(),
        enabled: () => focusedIn(root.current, latest.current.place) && latest.current.when(),
      }),
    [id, root],
  )
}
