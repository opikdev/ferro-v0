import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const COMPONENTS: Components = {
  p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-info underline-offset-2 hover:underline"
    >
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="mb-2.5 list-disc pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2.5 list-decimal pl-5">{children}</ol>,
  li: ({ children }) => <li className="py-0.5">{children}</li>,
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-medium">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-medium">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1.5 font-medium">{children}</h4>,
  blockquote: ({ children }) => (
    <blockquote className="mb-2.5 border-l-[1.5px] border-border pl-3 text-subtle-foreground">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre className="mb-2.5 overflow-x-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[12px] leading-relaxed tracking-normal [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="rounded-[4px] bg-raised px-1.25 py-px font-mono text-[12px] tracking-normal">
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="mb-2.5 overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border px-2 py-1 text-left font-medium">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border px-2 py-1">{children}</td>,
}

/** The agent's Markdown, styled like the rest of the thread. */
export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
      {text}
    </ReactMarkdown>
  )
}
