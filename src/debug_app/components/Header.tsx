import { Puzzle, Globe, Wifi, WifiOff } from "lucide-react"
import type { ControllerKind, StatusResponse } from "../lib/api.js"
import { Segmented } from "./ui/segmented.js"
import { Badge } from "./ui/badge.js"

export function Header({
  controller,
  onController,
  status,
}: {
  controller: ControllerKind
  onController: (c: ControllerKind) => void
  status?: StatusResponse
}) {
  const extConnected = status?.extension.connected ?? false

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-panel)] px-4">
      <div className="flex items-center gap-3">
        <div className="flex h-7 w-7 items-center justify-center rounded-[var(--radius)] bg-[var(--color-primary)] text-[var(--color-primary-fg)]">
          <Globe className="h-4 w-4" />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold">browser-control 调试台</span>
          <span className="text-[11px] text-[var(--color-muted)]">BrowserController Playground</span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {controller === "extension" &&
          (extConnected ? (
            <Badge variant="success">
              <Wifi className="h-3 w-3" /> 插件已连接
            </Badge>
          ) : (
            <Badge variant="warning">
              <WifiOff className="h-3 w-3" /> 等待插件连接
            </Badge>
          ))}

        <Segmented<ControllerKind>
          value={controller}
          onChange={onController}
          options={[
            {
              value: "playwright",
              label: (
                <>
                  <Globe className="h-3.5 w-3.5" /> Playwright
                </>
              ),
            },
            {
              value: "extension",
              label: (
                <>
                  <Puzzle className="h-3.5 w-3.5" /> Extension
                </>
              ),
            },
          ]}
        />
      </div>
    </header>
  )
}
