import { Icon } from '@/components/icon'

import { CARD_KINDS, KIND_INFO } from './kinds'
import { useLayout } from './store'
import type { Tab } from './tabs'
import type { CardId } from './tree'

export function CardBody({ card, tab }: { card: CardId; tab: Tab }) {
  if (tab.kind === null) return <KindPicker card={card} tab={tab} />
  const { icon, empty } = KIND_INFO[tab.kind]

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center p-5 text-center">
      <div className="flex max-w-60 flex-col items-center gap-1">
        <Icon icon={icon} className="mb-1.5 text-muted-foreground" />
        <p className="text-subtle-foreground">{empty.title}</p>
        <p className="text-muted-foreground">{empty.hint}</p>
      </div>
    </div>
  )
}

function KindPicker({ card, tab }: { card: CardId; tab: Tab }) {
  const chooseKind = useLayout((layout) => layout.chooseKind)

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center p-5">
      <div className="w-full max-w-64">
        <h2 id={`picker-${tab.id}`} className="px-2 pb-1.5 text-xs text-muted-foreground">
          Open in this tab
        </h2>
        <ul aria-labelledby={`picker-${tab.id}`} className="grid gap-px">
          {CARD_KINDS.map((kind) => {
            const info = KIND_INFO[kind]
            return (
              <li key={kind}>
                <button
                  type="button"
                  onClick={() => chooseKind(card, tab.id, kind)}
                  className="group/kind flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-hover focus-visible:bg-hover"
                >
                  <Icon
                    icon={info.icon}
                    className="mt-0.5 text-subtle-foreground group-hover/kind:text-foreground"
                  />
                  <span className="grid">
                    <span className="text-foreground">{info.label}</span>
                    <span className="text-xs text-muted-foreground">{info.purpose}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
