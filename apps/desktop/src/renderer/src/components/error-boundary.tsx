import { Alert02Icon } from '@hugeicons/core-free-icons'
import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'

interface Props {
  /** What broke, for the heading: "This card", "Ferro". */
  what: string
  children: ReactNode
}

interface State {
  error: Error | null
}

/** Keeps a render error to the part it happened in, with a way to try again. React still needs a
 * class for this. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.what} hit a problem:`, error, info.componentStack)
  }

  override render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="grid flex-1 place-items-center p-5 text-center">
        <div className="flex max-w-80 flex-col items-center gap-1.5">
          <Icon icon={Alert02Icon} size="lg" className="mb-1 text-destructive" />
          <p className="text-subtle-foreground">{this.props.what} hit a problem</p>
          <p className="text-[12px] break-words text-muted-foreground">{error.message}</p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </Button>
        </div>
      </div>
    )
  }
}
