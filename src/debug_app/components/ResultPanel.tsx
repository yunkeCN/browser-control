import { useEffect, useState } from "react"
import { CheckCircle2, XCircle, Clock, Inbox, Code2, Sparkles } from "lucide-react"

import type { InvokeResponse } from "../lib/api.js"
import { Badge } from "./ui/badge.js"
import { JsonViewer } from "./JsonViewer.js"
import { Segmented } from "./ui/segmented.js"
import { AiMarkdownView } from "./AiMarkdownView.js"
import { cn } from "../lib/utils.js"

export interface RunRecord {
  id: number
  controller: string
  method: string
  args: Record<string, unknown>
  response: InvokeResponse
}

type ViewMode = "raw" | "ai"

function ScreenshotView({ result }: { result: Record<string, unknown> }) {
  const format = (result.format as string) ?? "png"
  return (
    <div className="space-y-2">
      <div className="text-[11px] text-[var(--color-muted)]">
        {String(result.width)}×{String(result.height)} · {format}
      </div>
      <img
        src={`data:image/${format};base64,${result.data}`}
        alt="screenshot"
        className="max-w-full rounded-[var(--radius)] border border-[var(--color-border)]"
      />
    </div>
  )
}

function isScreenshot(result: unknown): result is Record<string, unknown> {
  return (
    !!result &&
    typeof result === "object" &&
    typeof (result as Record<string, unknown>).data === "string" &&
    "format" in (result as Record<string, unknown>) &&
    "width" in (result as Record<string, unknown>)
  )
}

export function ResultPanel({
  run,
  history,
  onSelectHistory,
}: {
  run?: RunRecord
  history: RunRecord[]
  onSelectHistory: (id: number) => void
}) {
  // 视图模式跟随 run 重置：每次新结果默认从 raw 开始。
  const [view, setView] = useState<ViewMode>("raw")
  useEffect(() => {
    setView("raw")
  }, [run?.id])

  if (!run) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-[var(--color-muted)]">
        <Inbox className="h-10 w-10 opacity-40" />
        <p className="text-sm">执行指令后，结果将显示在这里</p>
      </div>
    )
  }

  const { response } = run
  const hasAi = !!response.aiMarkdown

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] p-4">
        <div className="flex items-center gap-2">
          {response.ok ? (
            <Badge variant="success">
              <CheckCircle2 className="h-3 w-3" /> 成功
            </Badge>
          ) : (
            <Badge variant="danger">
              <XCircle className="h-3 w-3" /> 失败
            </Badge>
          )}
          <code className="font-mono text-xs text-[var(--color-muted)]">{run.method}</code>
          <Badge variant="outline">{run.controller}</Badge>
        </div>
        <div className="flex items-center gap-3">
          <Segmented<ViewMode>
            value={view}
            onChange={setView}
            options={[
              {
                value: "raw",
                label: (
                  <>
                    <Code2 className="h-3.5 w-3.5" /> Raw
                  </>
                ),
              },
              {
                value: "ai",
                label: (
                  <>
                    <Sparkles className="h-3.5 w-3.5" /> AI
                  </>
                ),
              },
            ]}
          />
          <span className="flex items-center gap-1 text-[11px] text-[var(--color-muted)]">
            <Clock className="h-3 w-3" />
            {response.durationMs}ms
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {view === "raw" ? (
          <RawView run={run} />
        ) : hasAi ? (
          <AiView run={run} />
        ) : (
          <div className="text-sm text-[var(--color-muted)]">
            该方法没有 AI 渲染器输出（aiMarkdown 为空）。
          </div>
        )}
      </div>

      {/* 历史记录 */}
      {history.length > 1 && (
        <div className="border-t border-[var(--color-border)] p-2">
          <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
            历史
          </div>
          <div className="max-h-40 overflow-y-auto">
            {history.map((h) => (
              <button
                key={h.id}
                onClick={() => onSelectHistory(h.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-[var(--radius)] px-2 py-1.5 text-left text-xs transition-colors hover:bg-[var(--color-panel-2)]",
                  h.id === run.id && "bg-[var(--color-panel-2)]",
                )}
              >
                {h.response.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--color-success)]" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--color-danger)]" />
                )}
                <span className="font-mono">{h.method}</span>
                <span className="ml-auto text-[var(--color-muted)]">{h.response.durationMs}ms</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function RawView({ run }: { run: RunRecord }) {
  const { response } = run
  return (
    <>
      <section className="mb-4">
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
          请求参数
        </div>
        <JsonViewer value={run.args} />
      </section>

      {response.ok ? (
        <section>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
            返回结果
          </div>
          {isScreenshot(response.result) ? (
            <ScreenshotView result={response.result} />
          ) : (
            <JsonViewer value={response.result} />
          )}
        </section>
      ) : (
        <section>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-danger)]">
            错误
          </div>
          <div className="space-y-2 rounded-[var(--radius)] border border-[color-mix(in_oklch,var(--color-danger)_40%,var(--color-border))] bg-[color-mix(in_oklch,var(--color-danger)_12%,transparent)] p-3">
            {response.error?.code && (
              <code className="font-mono text-xs text-[var(--color-danger)]">
                {response.error.code}
                {response.error.field ? ` · ${response.error.field}` : ""}
              </code>
            )}
            <p className="text-sm">{response.error?.message}</p>
          </div>
        </section>
      )}
    </>
  )
}

function AiView({ run }: { run: RunRecord }) {
  const { response } = run
  return (
    <div className="space-y-3">
      {response.artifactDir && (
        <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-panel-2)] px-3 py-2 text-[11px] text-[var(--color-muted)]">
          <span className="font-semibold text-[var(--color-fg)]">artifacts:</span>{" "}
          <code className="font-mono">{response.artifactDir}</code>
        </div>
      )}
      <AiMarkdownView
        markdown={response.aiMarkdown ?? ""}
        artifactDir={response.artifactDir}
      />
    </div>
  )
}
