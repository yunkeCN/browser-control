import { memo } from "react"

export const AiMarkdownView = memo(function AiMarkdownView({
  markdown,
}: {
  markdown: string
  artifactDir?: string
}) {
  return (
    <pre className="max-w-none whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-[var(--color-fg)]">
      {markdown}
    </pre>
  )
})
