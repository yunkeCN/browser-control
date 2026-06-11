import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Header } from "./Header.js"
import { CommandList } from "./CommandList.js"
import { ParamForm } from "./ParamForm.js"
import { ResultPanel, type RunRecord } from "./ResultPanel.js"
import { commandById, COMMANDS } from "../lib/commands.js"
import { buildArgs, BuildArgsError, seedForm, type FormState } from "../lib/buildArgs.js"
import { invoke, status, type ControllerKind, type StatusResponse } from "../lib/api.js"

export function App() {
  const [controller, setController] = useState<ControllerKind>("playwright")
  const [selectedId, setSelectedId] = useState<string>(COMMANDS[0]!.id)
  const command = commandById(selectedId)!

  // form state is kept per-command so switching back and forth preserves input.
  const [forms, setForms] = useState<Record<string, FormState>>({})
  const formState = forms[selectedId] ?? seedForm(command)

  const [running, setRunning] = useState(false)
  const [formError, setFormError] = useState<string>()
  const [history, setHistory] = useState<RunRecord[]>([])
  const [activeRunId, setActiveRunId] = useState<number>()
  const [statusInfo, setStatusInfo] = useState<StatusResponse>()
  const runSeq = useRef(0)

  useEffect(() => {
    let alive = true
    const poll = () => status().then((s) => alive && setStatusInfo(s)).catch(() => {})
    poll()
    const timer = setInterval(poll, 2500)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  const setField = useCallback(
    (name: string, value: string | boolean) => {
      setForms((prev) => ({
        ...prev,
        [selectedId]: { ...(prev[selectedId] ?? seedForm(command)), [name]: value },
      }))
    },
    [selectedId, command],
  )

  const resetForm = useCallback(() => {
    setForms((prev) => ({ ...prev, [selectedId]: seedForm(command) }))
    setFormError(undefined)
  }, [selectedId, command])

  const run = useCallback(async () => {
    setFormError(undefined)
    let args: Record<string, unknown>
    try {
      args = buildArgs(command, formState)
    } catch (e) {
      setFormError(e instanceof BuildArgsError ? e.message : String(e))
      return
    }

    setRunning(true)
    const response = await invoke(controller, command.id, args).catch((e) => ({
      ok: false as const,
      error: { message: `请求失败: ${String(e)}` },
      durationMs: 0,
    }))
    setRunning(false)

    const record: RunRecord = {
      id: ++runSeq.current,
      controller,
      method: command.id,
      args,
      response,
    }
    setHistory((prev) => [record, ...prev].slice(0, 50))
    setActiveRunId(record.id)
  }, [command, formState, controller])

  // ⌘/Ctrl + Enter to run
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault()
        if (!running) run()
      }
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [run, running])

  const activeRun = useMemo(
    () => history.find((h) => h.id === activeRunId),
    [history, activeRunId],
  )

  return (
    <div className="flex h-full flex-col bg-[var(--color-bg)]">
      <Header controller={controller} onController={setController} status={statusInfo} />

      <div className="grid min-h-0 flex-1 grid-cols-[clamp(220px,20vw,300px)_minmax(320px,1fr)_minmax(360px,1.2fr)]">
        {/* 左：指令 */}
        <div className="min-h-0 border-r border-[var(--color-border)] bg-[var(--color-panel)]">
          <CommandList selected={selectedId} onSelect={setSelectedId} />
        </div>

        {/* 中：参数 */}
        <div className="flex min-h-0 flex-col border-r border-[var(--color-border)]">
          <ParamForm
            command={command}
            state={formState}
            onField={setField}
            onRun={run}
            onReset={resetForm}
            running={running}
          />
          {formError && (
            <div className="border-t border-[var(--color-border)] bg-[color-mix(in_oklch,var(--color-danger)_12%,transparent)] px-4 py-2 text-xs text-[var(--color-danger)]">
              {formError}
            </div>
          )}
        </div>

        {/* 右：结果 */}
        <div className="min-h-0 bg-[var(--color-panel)]">
          <ResultPanel run={activeRun} history={history} onSelectHistory={setActiveRunId} />
        </div>
      </div>
    </div>
  )
}
