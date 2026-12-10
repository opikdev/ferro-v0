import { Alert02Icon } from '@hugeicons/core-free-icons'
import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'

interface Props {
  /** What broke, for the heading: "This card", "The sidebar". */
  what: string
  children: ReactNode
}

interface State {
  error: Error | null
  /** Where in the views it broke, for a bug report. */
  stack: string
}

/** Keeps a render error to the part it happened in, with a way to try again. React still needs a
 * class for this. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, stack: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.what} hit a problem:`, error, info.componentStack)
    this.setState({ stack: info.componentStack ?? '' })
  }

  override render(): ReactNode {
    const { error, stack } = this.state
    if (!error) return this.props.children
    const details = `${error.name}: ${error.message}\n${error.stack ?? ''}\n${stack}`.trim()
    return (
      <Empty role="alert">
        <EmptyHeader>
          <EmptyMedia className="text-destructive">
            <Icon icon={Alert02Icon} size="md" />
          </EmptyMedia>
          <EmptyTitle>{this.props.what} hit a problem</EmptyTitle>
          <EmptyDescription className="select-text">{error.message}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="secondary" onClick={() => this.setState({ error: null, stack: '' })}>
            Try again
          </Button>
          <Button variant="ghost" onClick={() => void window.ferro.copyText(details)}>
            Copy details
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
}
