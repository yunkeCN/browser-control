import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../../lib/utils.js"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-[var(--color-panel-2)] text-[var(--color-fg)]",
        success:
          "border-transparent bg-[color-mix(in_oklch,var(--color-success)_25%,transparent)] text-[var(--color-success)]",
        danger:
          "border-transparent bg-[color-mix(in_oklch,var(--color-danger)_25%,transparent)] text-[var(--color-danger)]",
        warning:
          "border-transparent bg-[color-mix(in_oklch,var(--color-warning)_22%,transparent)] text-[var(--color-warning)]",
        outline: "border-[var(--color-border)] text-[var(--color-muted)]",
      },
    },
    defaultVariants: { variant: "default" },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}
