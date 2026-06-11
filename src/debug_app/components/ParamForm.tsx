import { Play, RotateCcw, Loader2 } from "lucide-react"
import type { Command, Field } from "../lib/commands.js"
import type { FormState } from "../lib/buildArgs.js"
import { Input } from "./ui/input.js"
import { Textarea } from "./ui/textarea.js"
import { Label } from "./ui/label.js"
import { Select } from "./ui/select.js"
import { Switch } from "./ui/switch.js"
import { Button } from "./ui/button.js"

function FieldRow({
  field,
  value,
  onChange,
}: {
  field: Field
  value: string | boolean
  onChange: (value: string | boolean) => void
}) {
  if (field.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-panel-2)] px-3 py-2">
        <div className="flex flex-col">
          <span className="font-mono text-sm">{field.label}</span>
          {field.help && (
            <span className="text-[11px] text-[var(--color-muted)]">{field.help}</span>
          )}
        </div>
        <Switch checked={value as boolean} onChange={onChange} id={field.name} />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2">
        <Label htmlFor={field.name} className="font-mono">
          {field.label}
          {field.required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
        </Label>
        {field.help && (
          <span className="text-[11px] text-[var(--color-muted)]">{field.help}</span>
        )}
      </div>

      {field.type === "select" ? (
        <Select
          id={field.name}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        >
          {(field.options ?? []).map((opt) => (
            <option key={opt} value={opt}>
              {opt === "" ? "（默认）" : opt}
            </option>
          ))}
        </Select>
      ) : field.type === "textarea" || field.type === "json" ? (
        <Textarea
          id={field.name}
          value={value as string}
          rows={field.rows ?? 3}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={field.type === "json" ? "font-mono text-xs" : undefined}
        />
      ) : (
        <Input
          id={field.name}
          type={field.type === "number" ? "number" : "text"}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
        />
      )}
    </div>
  )
}

export function ParamForm({
  command,
  state,
  onField,
  onRun,
  onReset,
  running,
}: {
  command: Command
  state: FormState
  onField: (name: string, value: string | boolean) => void
  onRun: () => void
  onReset: () => void
  running: boolean
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--color-border)] p-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">{command.label}</h2>
          <code className="rounded bg-[var(--color-panel-2)] px-1.5 py-0.5 font-mono text-xs text-[var(--color-muted)]">
            {command.id}
          </code>
        </div>
        <p className="mt-1 text-xs text-[var(--color-muted)]">{command.description}</p>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-4">
          {command.fields.map((field) => (
            <FieldRow
              key={field.name}
              field={field}
              value={state[field.name] ?? ""}
              onChange={(v) => onField(field.name, v)}
            />
          ))}
          {command.fields.length === 0 && (
            <p className="text-sm text-[var(--color-muted)]">该指令无需参数。</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--color-border)] p-3">
        <Button onClick={onRun} disabled={running} className="flex-1">
          {running ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {running ? "执行中…" : "执行 (⌘↵)"}
        </Button>
        <Button variant="outline" size="icon" onClick={onReset} title="重置参数">
          <RotateCcw className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
