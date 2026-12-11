import { Children, type ReactNode } from 'react'
import type { Components, ExtraProps } from 'react-markdown'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { CodeSnippet } from '@/features/code/code-snippet'
import { languageNamed } from '@/features/code/highlight'
import { cn } from '@/lib/utils'

import { DiagramBlock } from './diagram-block'
import { HtmlBlock } from './html-block'
import { MarkdownImage } from './markdown-image'
import { FileLink } from './thread-files'

/** Past this many lines a code block folds, with a way to show the rest. */
const CODE_LINES = 24
const LANGUAGE_CLASS = /language-(\S+)/
/** Links leave the app only to the web; anything else may be a file in the worktree. */
const WEB_LINK = /^https?:\/\//
const INLINE_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml)[;,]/

const COMPONENTS: Components = {
  p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
  a: ({ children, href }) =>
    href && WEB_LINK.test(href) ? (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title={new URL(href).host}
        className="text-info underline-offset-2 hover:underline"
      >
        {children}
      </a>
    ) : (
      <FileLink text={href ?? ''} fallback={children}>
        {children}
      </FileLink>
    ),
  ul: ({ children }) => <ul className="mb-2.5 list-disc pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2.5 list-decimal pl-5">{children}</ol>,
  li: ({ children, className }) => (
    <li className={cn('py-0.5', className === 'task-list-item' && '-ml-5 list-none')}>
      {children}
    </li>
  ),
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-medium">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-medium">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1.5 font-medium">{children}</h4>,
  blockquote: ({ children }) => (
    <blockquote className="mb-2.5 border-l-[1.5px] border-border pl-3 text-subtle-foreground">
      {children}
    </blockquote>
  ),
  pre: Fence,
  code: ({ children }) => {
    const text = Children.toArray(children)
      .filter((child) => typeof child === 'string')
      .join('')
    const plain = (
      <code className="rounded-xs bg-raised px-1.25 py-px font-mono text-[12px] tracking-normal">
        {children}
      </code>
    )
    return (
      <FileLink text={text} fallback={plain}>
        {children}
      </FileLink>
    )
  },
  table: ({ children }) => (
    <div className="mb-2.5 overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border px-2 py-1 text-left font-medium">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border px-2 py-1">{children}</td>,
  hr: () => <hr className="my-4 border-border" />,
  img: ({ src, alt }) =>
    typeof src === 'string' ? <MarkdownImage src={src} alt={alt ?? ''} /> : null,
  // GFM task lists: the boxes say what's done, they don't take clicks.
  input: ({ checked, type }) =>
    type === 'checkbox' ? (
      <input
        type="checkbox"
        checked={checked ?? false}
        disabled
        aria-label={checked ? 'Done' : 'Not done'}
        className="mr-1.5 size-3.25 translate-y-px accent-progress"
      />
    ) : null,
}

/** A fenced code block, highlighted in the language its fence names. */
function Fence({ node }: { children?: ReactNode } & ExtraProps) {
  const code = node?.children[0]
  if (code?.type !== 'element') return null
  const text = code.children.map((child) => (child.type === 'text' ? child.value : '')).join('')
  const classes = code.properties.className
  const named = (
    Array.isArray(classes) ? classes.join(' ') : typeof classes === 'string' ? classes : ''
  ).match(LANGUAGE_CLASS)?.[1]
  if (named === 'mermaid') return <DiagramBlock code={text} />
  if (named === 'html') return <HtmlBlock code={text} />
  return (
    <div className="mb-2.5">
      <CodeSnippet
        code={text}
        language={named && languageNamed(named)}
        label={named}
        maxLines={CODE_LINES}
        description={named ? `${named} code` : 'Code'}
      />
    </div>
  )
}

/** Inline images may stay; every other URL is made safe as react-markdown does by default. */
function keepImages(url: string): string {
  return INLINE_IMAGE.test(url) ? url : defaultUrlTransform(url)
}

/** The agent's Markdown, styled like the rest of the thread. */
export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS} urlTransform={keepImages}>
      {text}
    </ReactMarkdown>
  )
}
