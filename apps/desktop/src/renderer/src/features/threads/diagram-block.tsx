import {
  Cancel01Icon,
  FitToScreenIcon,
  FullScreenIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { IconAction } from '@/components/icon'
import { ButtonGroup } from '@/components/ui/button-group'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { CodeSnippet } from '@/features/code/code-snippet'
import { languageNamed } from '@/features/code/highlight'

import {
  DiagramCanvas,
  type DiagramSize,
  diagramSize,
  MAX_ZOOM,
  zoomIn,
  zoomOut,
} from './diagram-canvas'
import { useDiagram } from './mermaid'

/** Source Mermaid can't draw folds past this many lines, as other code does. */
const CODE_LINES = 24
/** A tall diagram fits this height in the thread; full screen shows it larger. */
const INLINE_HEIGHT = 480
/** Full screen enlarges a small diagram only this far, so it doesn't turn into a poster. */
const FULL_SCREEN_LARGEST = 2

/** A Mermaid fence drawn as its diagram; source Mermaid can't draw stays code. */
export function DiagramBlock({ code }: { code: string }) {
  const svg = useDiagram(code)
  if (svg === null) {
    return (
      <div className="mb-2.5">
        <CodeSnippet
          code={code}
          language={languageNamed('mermaid')}
          label="mermaid"
          description="Diagram source"
          maxLines={CODE_LINES}
        />
      </div>
    )
  }
  if (svg === undefined) {
    return (
      <Card className="mb-2.5 gap-0 p-3 text-[length:inherit] shadow-none">
        <Skeleton className="h-40 w-full" />
      </Card>
    )
  }
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  const size = diagramSize(svg)
  return size ? (
    <Diagram src={src} size={size} />
  ) : (
    <Card className="mb-2.5 items-center gap-0 p-3 text-[length:inherit] shadow-none">
      <img src={src} alt="Diagram" className="h-auto max-w-full" />
    </Card>
  )
}

/** The diagram fitted to the thread, with zoom and full screen on hover. */
function Diagram({ src, size }: { src: string; size: DiagramSize }) {
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  return (
    <Card className="group/diagram relative mb-2.5 gap-0 overflow-visible p-3 text-[length:inherit] shadow-none">
      <DiagramCanvas src={src} size={size} zoom={zoom} height={INLINE_HEIGHT} />
      <ButtonGroup className="absolute top-2 right-2 gap-0.5 rounded-lg bg-raised p-0.5 opacity-0 shadow-popover transition-opacity duration-(--duration-fast) group-focus-within/diagram:opacity-100 group-hover/diagram:opacity-100">
        <ZoomActions zoom={zoom} onZoom={setZoom} />
        <IconAction icon={FullScreenIcon} label="Full screen" onClick={() => setFull(true)} />
      </ButtonGroup>
      <FullScreenDiagram src={src} size={size} open={full} onOpenChange={setFull} />
    </Card>
  )
}

/** Zoom in and out, and back to the fitted view; each shows only when it can act. */
function ZoomActions({ zoom, onZoom }: { zoom: number; onZoom: (zoom: number) => void }) {
  return (
    <>
      {zoom > 1 && <IconAction icon={FitToScreenIcon} label="Fit" onClick={() => onZoom(1)} />}
      {zoom > 1 && (
        <IconAction icon={ZoomOutIcon} label="Zoom out" onClick={() => onZoom(zoomOut(zoom))} />
      )}
      {zoom < MAX_ZOOM && (
        <IconAction icon={ZoomInIcon} label="Zoom in" onClick={() => onZoom(zoomIn(zoom))} />
      )}
    </>
  )
}

function FullScreenDiagram({
  src,
  size,
  open,
  onOpenChange,
}: {
  src: string
  size: DiagramSize
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [zoom, setZoom] = useState(1)
  const change = (next: boolean) => {
    onOpenChange(next)
    if (!next) setZoom(1)
  }
  const keys = (event: KeyboardEvent) => {
    const next = { '+': zoomIn(zoom), '=': zoomIn(zoom), '-': zoomOut(zoom), '0': 1 }[event.key]
    if (next === undefined || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    setZoom(next)
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent onKeyDown={keys} className="inset-3 flex flex-col bg-card">
        <DialogTitle className="sr-only">Diagram</DialogTitle>
        <DiagramCanvas
          src={src}
          size={size}
          zoom={zoom}
          largest={FULL_SCREEN_LARGEST}
          onZoom={setZoom}
          className="min-h-0 flex-1 rounded-2xl p-6"
        />
        <ButtonGroup className="absolute top-3 right-3 gap-0.5 rounded-lg bg-raised p-0.5 shadow-popover">
          <ZoomActions zoom={zoom} onZoom={setZoom} />
          <IconAction icon={Cancel01Icon} label="Close" onClick={() => change(false)} />
        </ButtonGroup>
      </DialogContent>
    </Dialog>
  )
}
