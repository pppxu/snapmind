import { memo, useRef, useState, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Copy, Check, CircleAlert } from 'lucide-react'

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null)
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const label =
    status === 'copied' ? '已复制' : status === 'failed' ? '复制失败，请手动复制' : '复制代码'
  return (
    <div className="codeblock">
      <button
        type="button"
        title={label}
        aria-label={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(ref.current?.textContent ?? '')
            setStatus('copied')
          } catch {
            setStatus('failed')
          }
          setTimeout(() => setStatus('idle'), 1500)
        }}
      >
        {status === 'failed' ? (
          <CircleAlert className="danger" size={14} />
        ) : status === 'copied' ? (
          <Check size={14} />
        ) : (
          <Copy size={14} />
        )}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}

// Keep model output local. Never load tracking images, raw HTML or remote link previews.
const components: Components = {
  img: ({ alt }) => <span>{alt}</span>,
  a: ({ children, href }) => (
    <span className="md-link">
      {children}
      {href && children !== href ? ' (' + href + ')' : ''}
    </span>
  ),
  table: ({ children }) => (
    <div className="table-wrap">
      <table>{children}</table>
    </div>
  ),
  pre: CodeBlock,
}
export default memo(function AnswerMarkdown({
  text,
  streaming = false,
}: {
  text: string
  streaming?: boolean
}) {
  return (
    <div className={'answer-markdown' + (streaming ? ' streaming' : '')}>
      <Markdown
        skipHtml
        components={components}
        remarkPlugins={[remarkGfm]}
        rehypePlugins={streaming ? [] : [rehypeHighlight]}
      >
        {text}
      </Markdown>
    </div>
  )
})
