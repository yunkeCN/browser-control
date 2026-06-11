import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { COMMANDS, GROUPS, type Command } from "../lib/commands.js"
import { Input } from "./ui/input.js"
import { cn } from "../lib/utils.js"

export function CommandList({
  selected,
  onSelect,
}: {
  selected: string
  onSelect: (id: string) => void
}) {
  const [query, setQuery] = useState("")

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = (c: Command) =>
      !q ||
      c.id.toLowerCase().includes(q) ||
      c.label.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q)
    return GROUPS.map((group) => ({
      group,
      items: COMMANDS.filter((c) => c.group === group && match(c)),
    })).filter((g) => g.items.length > 0)
  }, [query])

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--color-border)] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索指令…"
            className="pl-8"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {grouped.map(({ group, items }) => (
          <div key={group} className="mb-3">
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
              {group}
            </div>
            {items.map((cmd) => {
              const active = cmd.id === selected
              return (
                <button
                  key={cmd.id}
                  onClick={() => onSelect(cmd.id)}
                  className={cn(
                    "group flex w-full flex-col items-start gap-0.5 rounded-[var(--radius)] px-2.5 py-2 text-left transition-colors",
                    active
                      ? "bg-[var(--color-primary)] text-[var(--color-primary-fg)]"
                      : "hover:bg-[var(--color-panel-2)]",
                  )}
                >
                  <span className="text-sm font-medium">{cmd.label}</span>
                  <span
                    className={cn(
                      "font-mono text-[11px]",
                      active ? "text-[var(--color-primary-fg)]/80" : "text-[var(--color-muted)]",
                    )}
                  >
                    {cmd.id}
                  </span>
                </button>
              )
            })}
          </div>
        ))}
        {grouped.length === 0 && (
          <div className="px-3 py-6 text-center text-sm text-[var(--color-muted)]">
            无匹配指令
          </div>
        )}
      </div>
    </div>
  )
}
