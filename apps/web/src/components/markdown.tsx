import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Raw HTML is not rendered: react-markdown ignores it unless a plugin enables it. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, title, children: text }) => (
            <a
              href={href}
              title={title}
              {...(href?.startsWith('#') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
            >
              {text}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
