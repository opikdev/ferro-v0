import { CardView } from './card-view'
import { SplitView } from './split-view'
import { useLayout } from './store'

/** Every open card, or just the maximized one. */
export function Workspace() {
  const root = useLayout((layout) => layout.tree.root)
  const maximized = useLayout((layout) => layout.maximized)

  return (
    <main className="flex min-h-0 min-w-0 flex-1">
      {maximized === null ? <SplitView node={root} path={[]} /> : <CardView card={maximized} />}
    </main>
  )
}
