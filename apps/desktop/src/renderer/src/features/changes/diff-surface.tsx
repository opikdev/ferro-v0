import { registerCustomTheme } from '@pierre/diffs'
import { CodeView, type CodeViewHandle, type CodeViewProps } from '@pierre/diffs/react'
import type { Ref } from 'react'

import { FERRO_THEME } from '@/features/code/theme'

const DIFF_THEME = 'ferro-diff'
/** The file header's height; the viewer places rows by it, so the CSS below must match. */
export const HEADER_HEIGHT = 32
const SEPARATOR_HEIGHT = 24
const LINE_HEIGHT = 20

// Diffs sit on the card, as the shell and the file viewer do.
registerCustomTheme(DIFF_THEME, () =>
  Promise.resolve({
    ...FERRO_THEME,
    name: DIFF_THEME,
    colors: { ...FERRO_THEME.colors, 'editor.background': '#151514' },
  }),
)

/** The viewer draws in a shadow root; this restyles it in the app's palette and type. */
const SURFACE_CSS = `
:host {
  --diffs-font-family: var(--font-mono);
  --diffs-font-size: 12px;
  --diffs-line-height: ${LINE_HEIGHT}px;
  --diffs-bg-context-override: var(--card);
  --diffs-bg-buffer-override: var(--card);
  --diffs-bg-addition-override: rgb(195 238 112 / 0.07);
  --diffs-bg-deletion-override: rgb(239 141 132 / 0.07);
  --diffs-bg-addition-number-override: rgb(195 238 112 / 0.1);
  --diffs-bg-deletion-number-override: rgb(239 141 132 / 0.1);
  --diffs-bg-addition-emphasis-override: rgb(195 238 112 / 0.2);
  --diffs-bg-deletion-emphasis-override: rgb(239 141 132 / 0.2);
  --diffs-addition-color-override: var(--primary);
  --diffs-deletion-color-override: var(--destructive);
  --diffs-fg-number-override: var(--faint);
  --diffs-bg-separator-override: var(--raised);
  --diffs-bg-hover-override: var(--hover);
  --diffs-bg-selection-override: rgb(140 196 238 / 0.12);
  --diffs-bg-selection-number-override: rgb(140 196 238 / 0.2);
  /* A hunk's actions float over its first change, so their row may take no room. */
  --diffs-annotation-min-height: 0px;
}

[data-diffs-header] {
  position: sticky !important;
  top: 0;
  z-index: 4;
  height: ${HEADER_HEIGHT}px !important;
  min-height: ${HEADER_HEIGHT}px !important;
  padding: 0 !important;
  background-color: var(--raised) !important;
  border: 0 !important;
}

:is([data-separator="line-info"], [data-separator="line-info-basic"]) {
  height: ${SEPARATOR_HEIGHT}px !important;
  margin-block: 0 !important;
}

:is([data-separator="line-info"], [data-separator="line-info-basic"]) :is([data-separator-content], [data-expand-button]) {
  color: var(--faint) !important;
  font-family: var(--font-sans) !important;
  font-size: 11.5px !important;
}

:is([data-separator="line-info"], [data-separator="line-info-basic"]) :is([data-separator-content], [data-expand-button]):hover {
  color: var(--foreground) !important;
  background-color: var(--hover) !important;
}

[data-utility-button] {
  background-color: var(--primary);
  color: var(--primary-foreground);
}

[data-diff],
[data-file] {
  transition: opacity 200ms ease-out;
}

@starting-style {
  [data-diff],
  [data-file] {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-diff],
  [data-file] {
    transition: none;
  }
}
`

export type SurfaceOptions<A> = Omit<
  NonNullable<CodeViewProps<A, undefined>['options']>,
  'theme' | 'themeType' | 'unsafeCSS' | 'itemMetrics' | 'layout'
>

type SurfaceProps<A> = Omit<Extract<CodeViewProps<A, undefined>, { items: unknown }>, 'options'> & {
  options: SurfaceOptions<A>
  viewerRef?: Ref<CodeViewHandle<A, undefined>>
}

/** `@pierre/diffs`' viewer in Ferro's colours: every file's diff in one scroll, headers sticky. */
export function DiffSurface<A>({ options, viewerRef, ...props }: SurfaceProps<A>) {
  return (
    <CodeView<A>
      {...props}
      {...(viewerRef ? { ref: viewerRef } : {})}
      options={{
        ...options,
        theme: DIFF_THEME,
        themeType: 'dark',
        unsafeCSS: SURFACE_CSS,
        stickyHeaders: true,
        itemMetrics: {
          diffHeaderHeight: HEADER_HEIGHT,
          hunkSeparatorHeight: SEPARATOR_HEIGHT,
          lineHeight: LINE_HEIGHT,
          spacing: 0,
          paddingTop: 0,
          paddingBottom: 8,
        },
        layout: { paddingTop: 0, paddingBottom: 0, gap: 2 },
      }}
    />
  )
}
