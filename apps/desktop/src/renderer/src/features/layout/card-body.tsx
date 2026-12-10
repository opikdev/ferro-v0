import { HugeiconsIcon } from '@hugeicons/react'

import { CARD_KINDS, KIND_INFO } from './kinds'
import { useLayout } from './store'
import type { Tab } from './tabs'
import type { CardId } from './tree'

export function CardBody({ card, tab }: { card: CardId; tab: Tab }) {
  if (tab.kind === null) return <KindPicker card={card} tab={tab} />
  const info = KIND_INFO[tab.kind]

  return (
    <div
      role="tabpanel"
      className="grid flex-1 place-items-center p-5 text-center text-muted-foreground"
    >
      <div className="flex flex-col items-center gap-2">
        <HugeiconsIcon icon={info.icon} size={22} strokeWidth={1.5} />
        <p>{info.purpose}</p>
      </div>
    </div>
  )
}

function KindPicker({ card, tab }: { card: CardId; tab: Tab }) {
  const chooseKind = useLayout((layout) => layout.chooseKind)

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center p-5">
      <ul aria-label="Open in this tab" className="grid w-full max-w-sm gap-1">
        {CARD_KINDS.map((kind) => {
          const info = KIND_INFO[kind]
          return (
            <li key={kind}>
              <button
                type="button"
                onClick={() => chooseKind(card, tab.id, kind)}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left outline-none hover:bg-hover focus-visible:bg-hover"
              >
                <HugeiconsIcon
                  icon={info.icon}
                  size={16}
                  strokeWidth={1.5}
                  className="text-subtle-foreground"
                />
                <span className="text-foreground">{info.label}</span>
                <span className="ml-auto truncate text-muted-foreground">{info.purpose}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
