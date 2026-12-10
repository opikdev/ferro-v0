import { SplitView } from './split-view'
import { useLayout } from './store'

/** Every open card; a maximized card fills the space while the others shrink away. */
export function Workspace() {
  const root = useLayout((layout) => layout.tree.root)

  return (
    <main className="flex min-h-0 min-w-0 flex-1">
      <SplitView node={root} path={[]} />
    </main>
  )
}
