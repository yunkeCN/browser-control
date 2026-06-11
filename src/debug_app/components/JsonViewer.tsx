import { useMemo, useState, memo } from "react"
import JsonView from "@uiw/react-json-view"
import { vscodeTheme } from "@uiw/react-json-view/vscode"
import { ChevronsDownUp, ChevronsUpDown, Copy, Check } from "lucide-react"
import { Button } from "./ui/button.js"

// Override the vscode theme background/border so it blends into our panels.
const theme = {
  ...vscodeTheme,
  "--w-rjv-background-color": "transparent",
  "--w-rjv-border-left": "1px solid var(--color-border)",
  "--w-rjv-line-color": "var(--color-border)",
  fontFamily:
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  fontSize: "12.5px",
  lineHeight: "1.6",
} as React.CSSProperties

// `memo` avoids re-rendering when `value` reference is stable (same object identity).
// Without it, every parent re-render would force the entire JSON tree to reconcile.
export const JsonViewer = memo(function JsonViewer({ value }: { value: unknown }) {
  // Default collapsed so large JSON only shows first 2 levels, keeping DOM node count low.
  // Users can expand individual nodes inline or toggle "展开" to show everything.
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const [revision, setRevision] = useState(0)

  const text = useMemo(() => {
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      return String(value)
    }
  }, [value])

  // Primitive (non-object) results render as a simple value rather than a tree.
  const isObject = value !== null && typeof value === "object"

  return (
    <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-panel-2)]">
      <div className="flex items-center justify-end gap-1 border-b border-[var(--color-border)] px-2 py-1">
        {isObject && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setExpanded((e) => !e)
              setRevision((r) => r + 1)
            }}
            title={expanded ? "全部折叠" : "全部展开"}
          >
            {expanded ? (
              <ChevronsDownUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronsUpDown className="h-3.5 w-3.5" />
            )}
            {expanded ? "折叠" : "展开"}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "已复制" : "复制"}
        </Button>
      </div>

      <div className="overflow-auto p-3">
        {isObject ? (
          <JsonView
            key={revision}
            value={value as object}
            style={theme}
            collapsed={expanded ? false : 2}
            displayDataTypes={false}
            displayObjectSize
            indentWidth={14}
            shortenTextAfterLength={120}
            enableClipboard
          />
        ) : (
          <pre className="font-mono text-xs leading-relaxed">{text}</pre>
        )}
      </div>
    </div>
  )
})
