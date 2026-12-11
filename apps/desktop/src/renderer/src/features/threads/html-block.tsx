import { useRef, useState } from 'react'

import { RenderedBlock } from './rendered-block'

/** A page shows at least this tall, and grows with its content up to the most. */
const MIN_HEIGHT_PX = 80
const MAX_HEIGHT_PX = 560

/**
 * An HTML fence shown as the page it makes. The frame may not run script, submit forms, open
 * windows or navigate, and it inherits the app's policy, so it fetches nothing either.
 */
export function HtmlBlock({ code }: { code: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(MIN_HEIGHT_PX)
  const fit = () => {
    const page = frame.current?.contentDocument?.documentElement
    if (!page) return
    setHeight(Math.min(MAX_HEIGHT_PX, Math.max(MIN_HEIGHT_PX, page.scrollHeight)))
  }
  const view = (
    <iframe
      ref={frame}
      title="HTML preview"
      // Same origin only so the height can be read; without allow-scripts nothing in it runs.
      sandbox="allow-same-origin"
      srcDoc={code}
      onLoad={fit}
      style={{ height }}
      className="w-full rounded-md bg-white"
    />
  )
  return <RenderedBlock label="HTML preview" language="html" code={code} view={view} />
}
