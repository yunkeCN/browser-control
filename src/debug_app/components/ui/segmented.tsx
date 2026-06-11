import { cn } from "../../lib/utils.js"

export interface SegmentedOption<T extends string> {
  value: T
  label: React.ReactNode
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T
  onChange: (value: T) => void
  options: SegmentedOption<T>[]
  className?: string
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-panel)] p-1",
        className,
      )}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-[calc(var(--radius)-0.25rem)] px-3 py-1.5 text-sm font-medium transition-colors",
            value === opt.value
              ? "bg-[var(--color-primary)] text-[var(--color-primary-fg)]"
              : "text-[var(--color-muted)] hover:text-[var(--color-fg)]",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
