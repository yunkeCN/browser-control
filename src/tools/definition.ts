import Type from "typebox"

export type ToolDefinition<T extends Type.TSchema> = {
  name: string
  description: string
  parameters: T
}

// ---------------------------------------------------------------------------
// Shared sub-structures
// ---------------------------------------------------------------------------

const TargetParam = Type.Optional(Type.String({
  description:
    "ARIA element ref from a prior `snapshot` (e.g. `@e3`, `@f1e7`; leading `@` optional). Preferred over " +
    "`element` — robust to dynamic classes. Becomes stale after the page mutates → `STALE_TARGET`.",
}))

const ElementParam = Type.Optional(Type.String({
  description: "CSS selector (first match). Use when no snapshot `ref` is available.",
}))

const ModifiersParam = Type.Optional(Type.Array(
  Type.Union([
    Type.Literal("Alt"),
    Type.Literal("Control"),
    Type.Literal("Meta"),
    Type.Literal("Shift"),
  ]),
  { description: "Modifier keys held during the action, e.g. ['Control', 'Shift']." },
))

const ButtonParam = Type.Optional(Type.Union([
  Type.Literal("left"),
  Type.Literal("right"),
  Type.Literal("middle"),
], { description: "Mouse button. Default `left`." }))

const ObsSecondsParam = Type.Optional(Type.Number({
  description: "Observation window (seconds) after the action for capturing DOM/network changes. Default ~0.5, clamped to [0, 10]; 0 disables.",
  minimum: 0,
  maximum: 10,
}))

const InterceptRequestsParam = Type.Optional(Type.Object({
  filter: Type.Optional(Type.String({ description: "URL substring; keep only requests whose URL contains it." })),
  startIndex: Type.Optional(Type.Integer({ description: "Skip this many from the filtered list (0-based).", minimum: 0 })),
  maxRequests: Type.Optional(Type.Integer({ description: "Max requests to keep after `startIndex`.", minimum: 1 })),
}, {
  description: "Post-filter for captured network requests. Does NOT control whether requests are sent.",
}))

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export const CreateSessionParameters = Type.Object({
  name: Type.String({ description: "Non-empty session name.", minLength: 1 }),
})

export const CreateSessionTool: ToolDefinition<typeof CreateSessionParameters> = {
  name: "create_session",
  description:
    "Create or activate a named browser session. New name → fresh session with a blank page. Existing name → " +
    "activated and `created: false` is returned (surfaced as a warning since duplicate creation usually " +
    "signals a state-management bug).",
  parameters: CreateSessionParameters,
}

export const CloseSessionParameters = Type.Object({
  name: Type.Optional(Type.String({ description: "Session name. Omit for the active session." })),
})

export const CloseSessionTool: ToolDefinition<typeof CloseSessionParameters> = {
  name: "close_session",
  description:
    "Close a session and release its network recorder. Does NOT close the underlying browser context — tabs " +
    "may remain at the browser level. Throws `SESSION_NOT_FOUND` if missing.",
  parameters: CloseSessionParameters,
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

export const NavigateParameters = Type.Object({
  url: Type.String({ description: "Full URL including protocol.", format: "uri" }),
  newTab: Type.Optional(Type.Boolean({ description: "Open in a new tab instead of the active one." })),
  timeoutMs: Type.Optional(Type.Integer({ description: "Timeout for `domcontentloaded` (ms). Default 30000.", minimum: 1 })),
})

export const NavigateTool: ToolDefinition<typeof NavigateParameters> = {
  name: "navigate",
  description:
    "Navigate to a URL in the current session. Waits for `domcontentloaded`. A redirect (final URL ≠ requested) " +
    "is reported in `warnings`. A fresh snapshot is returned alongside.",
  parameters: NavigateParameters,
}

export const NavigateBackParameters = Type.Object({
  tabId: Type.Union([Type.Integer({ minimum: 1 }), Type.String()], {
    description: "Tab ID (positive integer; string-encoded is also accepted).",
  }),
})

export const NavigateBackTool: ToolDefinition<typeof NavigateBackParameters> = {
  name: "navigate_back",
  description: "Browser back-navigation in the given tab. Silent no-op if there is no history.",
  parameters: NavigateBackParameters,
}

export const TabsParameters = Type.Object({
  action: Type.Union([
    Type.Literal("list"),
    Type.Literal("close"),
    Type.Literal("select"),
  ], { description: "`list`, `close`, or `select`." }),
  tabId: Type.Optional(Type.String({ description: "Target tab ID. Required for `select`." })),
  match: Type.Optional(Type.String({ description: "Substring filter on title/url. For `close` / `select` it's used when `tabId` is absent." })),
})

export const TabsTool: ToolDefinition<typeof TabsParameters> = {
  name: "tabs",
  description:
    "Manage tabs in the current session. `list` returns all tabs (optional `match` filter); `close` closes " +
    "by `tabId` or `match` (both omitted → active tab); `select` brings a tab to the foreground.",
  parameters: TabsParameters,
}

// ---------------------------------------------------------------------------
// Page state
// ---------------------------------------------------------------------------

export const SnapshotParameters = Type.Object({
  tabId: Type.Optional(Type.Integer({ description: "Target tab ID. Default: active tab.", minimum: 1 })),
  boxes: Type.Optional(Type.Boolean({ description: "Include viewport-relative bounding box per node (CSS pixels)." })),
  roles: Type.Optional(Type.Array(Type.String(), {
    description: "Keep only nodes whose ARIA role is in this list, e.g. ['button', 'link', 'textbox'].",
  })),
  tags: Type.Optional(Type.Array(Type.String(), { description: "Keep only nodes whose HTML tag is in this list, e.g. ['a', 'input']." })),
  textIncludes: Type.Optional(Type.String({ description: "Keep only nodes whose visible text contains this substring." })),
  visibleTextOnly: Type.Optional(Type.Boolean({ description: "Drop nodes without visible text." })),
  viewportOnly: Type.Optional(Type.Boolean({ description: "Keep only nodes visible in the viewport." })),
})

export const SnapshotTool: ToolDefinition<typeof SnapshotParameters> = {
  name: "snapshot",
  description:
    "Capture the ARIA accessibility tree of the page (incl. iframes). Every node carries a `ref` (e.g. " +
    "`@e3`) — pass that as `target` to subsequent click/type/hover/... calls. **Call this before most " +
    "interactions.**",
  parameters: SnapshotParameters,
}

export const GetTextParameters = Type.Object({
  target: TargetParam,
  element: ElementParam,
})

export const GetTextTool: ToolDefinition<typeof GetTextParameters> = {
  name: "get_text",
  description:
    "Render the target element's visible content as Markdown (preserves headings, lists, tables, links, " +
    "code). Falls back to `<body>` when no element is given. Skips script / style / svg / iframe and " +
    "`display:none` / `aria-hidden` nodes.",
  parameters: GetTextParameters,
}

export const NetworkListParameters = Type.Object({
  tabId: Type.Optional(Type.Integer({ description: "Filter by tab ID.", minimum: 1 })),
  method: Type.Optional(Type.String({ description: "Filter by HTTP method." })),
  statusCode: Type.Optional(Type.Integer({ description: "Filter by HTTP status code.", minimum: 1 })),
  urlFilter: Type.Optional(Type.String({ description: "URL substring filter." })),
  responseSearch: Type.Optional(Type.String({ description: "Case-insensitive substring search over captured response bodies." })),
  limit: Type.Optional(Type.Integer({ description: "Max requests to return (keeps the N most recent).", minimum: 1 })),
  lastSeconds: Type.Optional(Type.Number({ description: "Only requests initiated in the last N seconds.", minimum: 0 })),
})

export const NetworkListTool: ToolDefinition<typeof NetworkListParameters> = {
  name: "network_list",
  description:
    "List recorded network requests of the current session, newest first. Returns metadata only — pass " +
    "an `id` to `network_detail` for headers / request body / response body.",
  parameters: NetworkListParameters,
}

export const NetworkDetailParameters = Type.Object({
  requestId: Type.String({ description: "Request ID from `network_list` or `Observation.networks[*].id`.", minLength: 1 }),
})

export const NetworkDetailTool: ToolDefinition<typeof NetworkDetailParameters> = {
  name: "network_detail",
  description:
    "Full details of one network request by `id`: headers, request body, response body, status, MIME type. " +
    "Body may be empty for non-text content or capture failure — `responseBodyError` explains why.",
  parameters: NetworkDetailParameters,
}

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------

export const ClickParameters = Type.Object({
  target: TargetParam,
  element: ElementParam,
  scrollToViewFirst: Type.Optional(Type.Boolean({
    description: "Scroll element into view before clicking (the scroll itself happens outside the observation window).",
  })),
  obsSeconds: ObsSecondsParam,
  force: Type.Optional(Type.Boolean({ description: "Skip Playwright's actionability checks (visible / hittable / not obscured)." })),
  clickCount: Type.Optional(Type.Integer({ description: "1 = single click (default), 2 = double click.", minimum: 1 })),
  modifiers: ModifiersParam,
  button: ButtonParam,
  interceptRequests: InterceptRequestsParam,
})

export const ClickTool: ToolDefinition<typeof ClickParameters> = {
  name: "click",
  description:
    "Click an element. Provide `target` (preferred, from snapshot) or `element` (CSS); `target` wins if " +
    "both are given. Stale ref → `STALE_TARGET` (re-snapshot); missing element → `TARGET_NOT_FOUND`.",
  parameters: ClickParameters,
}

export const ClickTextByXyParameters = Type.Object({
  text: Type.String({ description: "Expected text at the (x, y) point. Case-insensitive substring match.", minLength: 1 }),
  x: Type.Number({ description: "Viewport X (CSS pixels)." }),
  y: Type.Number({ description: "Viewport Y (CSS pixels)." }),
  roles: Type.Optional(Type.Array(Type.String(), {
    description: "Optional ARIA role whitelist. The element at (x, y) must have a matching `role` (or fall back to lowercase tag).",
  })),
  obsSeconds: ObsSecondsParam,
  force: Type.Optional(Type.Boolean({ description: "Skip Playwright actionability checks." })),
  clickCount: Type.Optional(Type.Integer({ description: "1 = single, 2 = double.", minimum: 1 })),
  modifiers: ModifiersParam,
  button: ButtonParam,
  interceptRequests: InterceptRequestsParam,
})

export const ClickTextByXyTool: ToolDefinition<typeof ClickTextByXyParameters> = {
  name: "click_text_by_xy",
  description:
    "Click at viewport (x, y) with `text` (required) and optional `roles` as safety checks: the element " +
    "at that point must contain `text` (case-insensitive substring) and, if `roles` is given, match a role " +
    "in the list — otherwise the click is rejected as `TEXT_MISMATCH`. **Ideal for screenshot- or " +
    "vision-model-derived coordinates** — the checks catch drift / wrong elements.",
  parameters: ClickTextByXyParameters,
}

export const ScrollParameters = Type.Object({
  deltaX: Type.Optional(Type.Number({ description: "Horizontal scroll in pixels (positive = right)." })),
  deltaY: Type.Optional(Type.Number({ description: "Vertical scroll in pixels (positive = down)." })),
  obsSeconds: ObsSecondsParam,
  mousePosition: Type.Optional(Type.Union([
    Type.Object({
      in_target: Type.String({ description: "Element ref (`@e…`). Mouse is moved to its center before scrolling — scrolls the element's own scroll container." }),
    }),
    Type.Object({
      pointX: Type.Number({ description: "Mouse X (viewport CSS pixels)." }),
      pointY: Type.Number({ description: "Mouse Y (viewport CSS pixels)." }),
    }),
  ], {
    description: "Optional mouse position before scrolling — useful for scrolling a nested container. Omit to use the current mouse position.",
  })),
})

export const ScrollTool: ToolDefinition<typeof ScrollParameters> = {
  name: "scroll",
  description:
    "Mouse-wheel scroll. Set `deltaX` / `deltaY` in pixels; optionally move the mouse first to scroll a " +
    "nested container (e.g. a list inside a dialog). Zero delta is a no-op.",
  parameters: ScrollParameters,
}

export const DownloadParameters = Type.Object({
  url: Type.String({ description: "Full URL of the file.", format: "uri" }),
  filename: Type.Optional(Type.String({ description: "Custom save name (no path). Default: browser-suggested or URL basename." })),
  saveAs: Type.Optional(Type.Boolean({ description: "Reserved — accepted for compatibility but no Save-As dialog is shown." })),
})

export const DownloadTool: ToolDefinition<typeof DownloadParameters> = {
  name: "download",
  description:
    "Download a URL to the local downloads directory. Tries an in-page `<a download>` click first; falls " +
    "back to HTTP fetch via Playwright's request context if no `download` event fires within 5s. Returns " +
    "`path` — an **absolute local file path you can read directly from disk**. A non-`complete` state is " +
    "surfaced as a warning.",
  parameters: DownloadParameters,
}

export const DragParameters = Type.Object({
  startX: Type.Optional(Type.Number({ description: "Start X (viewport CSS pixels). Required for coordinate→coordinate mode." })),
  startY: Type.Optional(Type.Number({ description: "Start Y (viewport CSS pixels). Required for coordinate→coordinate mode." })),
  endX: Type.Optional(Type.Number({ description: "End X (viewport CSS pixels). Required for coordinate→coordinate and element→coordinate modes." })),
  endY: Type.Optional(Type.Number({ description: "End Y (viewport CSS pixels). Required for coordinate→coordinate and element→coordinate modes." })),
  startTarget: Type.Optional(Type.String({ description: "Source element ref from `snapshot`, e.g. `@e3`. Required for element→element and element→coordinate modes." })),
  endTarget: Type.Optional(Type.String({ description: "Drop target element ref from `snapshot`, e.g. `@e8`. Required for element→element mode." })),
}, {
  description: "Exactly one drag mode (mutually exclusive): (1) coordinate → coordinate: all four `startX/startY/endX/endY`; " +
    "(2) element → element: `startTarget` + `endTarget`; (3) element → coordinate: `startTarget` + `endX/endY`. " +
    "Do not mix fields from different modes.",
})

export const DragTool: ToolDefinition<typeof DragParameters> = {
  name: "drag",
  description:
    "Drag and drop using exactly one mode: (1) coordinate → coordinate with `startX`, `startY`, `endX`, " +
    "`endY`; (2) element → element with `startTarget`, `endTarget`; (3) element → coordinate with " +
    "`startTarget`, `endX`, `endY`. Element refs come from `snapshot`. Do not mix fields from different modes.",
  parameters: DragParameters,
}

export const FillFormParameters = Type.Object({
  fields: Type.Array(Type.Object({
    name: Type.String({
      description:
        "Field name. When `inputTarget` / `inputElement` is absent, the locator is resolved by " +
        "`getByLabel(name)` → `getByPlaceholder(name)` → `getByRole(<type>, { name: /name/i })`.",
      minLength: 1,
    }),
    type: Type.Union([
      Type.Literal("textbox"),
      Type.Literal("checkbox"),
      Type.Literal("radio"),
      Type.Literal("combobox"),
      Type.Literal("slider"),
    ], {
      description:
        "Field kind, which decides the fill strategy: textbox → `fill`; checkbox/radio → " +
        "`setChecked('true'|'false')`; combobox → `selectOption({ label: value })`; slider → set value + " +
        "dispatch input/change.",
    }),
    value: Type.String({ description: "Field value. Use the strings 'true' / 'false' for boolean fields.", minLength: 1 }),
    inputTarget: Type.Optional(Type.String({ description: "Explicit element ref for this input." })),
    inputElement: Type.Optional(Type.String({ description: "Explicit CSS selector for this input." })),
  }), { description: "Fields to fill (at least one).", minItems: 1 }),
})

export const FillFormTool: ToolDefinition<typeof FillFormParameters> = {
  name: "fill_form",
  description:
    "Fill multiple form fields in one call. Each field is independent — a failure in one is reported in " +
    "`failed` without aborting the rest. Prefer `inputTarget` / `inputElement` over `name` fuzzy matching " +
    "to avoid hitting the wrong control.",
  parameters: FillFormParameters,
}

export const UploadFileParameters = Type.Object({
  inputTarget: Type.Optional(Type.String({ description: "Ref of the `<input type=file>`." })),
  inputElement: Type.Optional(Type.String({ description: "CSS selector for the `<input type=file>`." })),
  paths: Type.Array(Type.String({ minLength: 1 }), {
    description: "**Absolute** file paths (at least one; multi-file needs `multiple` on the input). Each must be readable.",
    minItems: 1,
  }),
})

export const UploadFileTool: ToolDefinition<typeof UploadFileParameters> = {
  name: "upload_file",
  description:
    "Set files on a file input via `setInputFiles`. Must provide `inputTarget` or `inputElement` to locate " +
    "the input — no need to click \"Choose File\". Does NOT submit the form — pair with a click on the " +
    "submit button to see downstream effects.",
  parameters: UploadFileParameters,
}

export const HandleDialogParameters = Type.Object({
  accept: Type.Boolean({ description: "true → `dialog.accept(promptText)`; false → `dialog.dismiss()`." }),
  promptText: Type.Optional(Type.String({ description: "Text for a prompt dialog. Ignored by alert / confirm." })),
})

export const HandleDialogTool: ToolDefinition<typeof HandleDialogParameters> = {
  name: "handle_dialog",
  description:
    "Accept or dismiss the currently pending browser dialog (alert / confirm / prompt / beforeunload). " +
    "Pending dialogs are auto-captured by the page's `dialog` event; throws `DIALOG_NOT_FOUND` if none.",
  parameters: HandleDialogParameters,
}

export const HoverParameters = Type.Object({
  target: TargetParam,
  element: ElementParam,
})

export const HoverTool: ToolDefinition<typeof HoverParameters> = {
  name: "hover",
  description: "Hover over an element — commonly to open hover menus or trigger tooltips.",
  parameters: HoverParameters,
}

export const PressParameters = Type.Object({
  target: TargetParam,
  element: ElementParam,
  key: Type.String({
    description: "Playwright key name, e.g. 'Enter', 'Tab', 'Escape', 'ArrowUp', 'a', 'F5'.",
    minLength: 1,
  }),
  modifiers: ModifiersParam,
  obsSeconds: ObsSecondsParam,
})

export const PressTool: ToolDefinition<typeof PressParameters> = {
  name: "press",
  description:
    "Press and release a single key. If `target` / `element` is given, focuses it first; otherwise presses " +
    "on the current focus. `modifiers` are held during the press (combos like Ctrl+C, Shift+Tab).",
  parameters: PressParameters,
}

export const TypeParameters = Type.Object({
  target: TargetParam,
  element: ElementParam,
  text: Type.String({ description: "Text to type.", minLength: 1 }),
  submit: Type.Optional(Type.Boolean({ description: "Press Enter after typing." })),
  slowly: Type.Optional(Type.Boolean({
    description:
      "Type character-by-character (fires per-char keydown/keypress/input — needed for autosuggest / " +
      "input masks). Default false uses `locator.fill` (bulk-set).",
  })),
  obsSeconds: ObsSecondsParam,
})

export const TypeTool: ToolDefinition<typeof TypeParameters> = {
  name: "type",
  description:
    "Type text into an editable element (input / textarea / contenteditable). `slowly=false` (default) uses " +
    "`fill` — most reliable. `slowly=true` fires per-character events for autosuggest / masks. " +
    "`submit=true` appends Enter.",
  parameters: TypeParameters,
}

export const EvaluateParameters = Type.Object({
  target: TargetParam,
  element: ElementParam,
  function: Type.String({
    description:
      "JavaScript function literal as a string. With `target`/`element`: `(element) => { ... }` (receives " +
      "the DOM element). Without: `() => { ... }` or `async () => { ... }` (runs in page context).",
    minLength: 1,
  }),
})

export const EvaluateTool: ToolDefinition<typeof EvaluateParameters> = {
  name: "evaluate",
  description:
    "Run a JS function literal in page context (or against an element). Internally eval'd then called and " +
    "awaited. Returns the JSON-stringified result and console messages captured during execution.",
  parameters: EvaluateParameters,
}

export const RunCodeUnsafeParameters = Type.Object({
  code: Type.Optional(Type.String({
    description: "JS function source `async (page) => { ... }`. Mutually exclusive with `filename`; `filename` wins.",
    minLength: 1,
  })),
  filename: Type.Optional(Type.String({ description: "Absolute path to a script file. Higher priority than `code`.", minLength: 1 })),
  obsSeconds: ObsSecondsParam,
})

export const RunCodeUnsafeTool: ToolDefinition<typeof RunCodeUnsafeParameters> = {
  name: "run_code_unsafe",
  description:
    "[DANGEROUS / Playwright backend only] Execute an arbitrary `async (page) => { ... }` snippet via " +
    "eval in the Playwright server — effectively RCE, use trusted input only. Returns the function's " +
    "JSON-serialized result + page console messages. **Chrome extension backend rejects this call.**",
  parameters: RunCodeUnsafeParameters,
}

export const ScreenshotParameters = Type.Object({
  tabId: Type.Optional(Type.Integer({ description: "Target tab. Default: active tab.", minimum: 1 })),
  format: Type.Optional(Type.Union([
    Type.Literal("png"),
    Type.Literal("jpeg"),
    Type.Literal("webp"),
  ], { description: "Image format. Default `png`. (`webp` is accepted but rendered as png.)" })),
  quality: Type.Optional(Type.Integer({ description: "JPEG quality 0-100. Ignored for png.", minimum: 0, maximum: 100 })),
  clip: Type.Optional(Type.Object({
    x: Type.Number({ description: "Region left (viewport CSS pixels)." }),
    y: Type.Number({ description: "Region top (viewport CSS pixels)." }),
    width: Type.Number({ description: "Region width (CSS pixels)." }),
    height: Type.Number({ description: "Region height (CSS pixels)." }),
    scale: Type.Optional(Type.Number({ description: "Device pixel ratio. Default 1." })),
  }, { description: "Capture only this region. Mutually exclusive with `fullPage` — `fullPage` wins if both are set." })),
  fullPage: Type.Optional(Type.Boolean({ description: "Capture the entire scrollable page. With this, returned width/height are 0." })),
})

export const ScreenshotTool: ToolDefinition<typeof ScreenshotParameters> = {
  name: "screenshot",
  description:
    "Screenshot the page or a clip. **You receive a file path to an image artifact, NOT inline Base64** — " +
    "open the file with an image viewer or attach to a vision-capable model. Three modes: `fullPage=true` " +
    "(whole scrollable page), `clip` (just that rectangle), neither (current viewport).",
  parameters: ScreenshotParameters,
}

export const WaitForParameters = Type.Object({
  text: Type.Optional(Type.String({ description: "Wait for text containing this substring to appear (visible).", minLength: 1 })),
  textGone: Type.Optional(Type.String({ description: "Wait for text containing this substring to disappear (hidden).", minLength: 1 })),
  time: Type.Optional(Type.Number({ description: "Unconditional sleep in seconds (positive).", exclusiveMinimum: 0 })),
  timeoutMs: Type.Optional(Type.Integer({ description: "Overall timeout (ms). Default 30000.", minimum: 1 })),
})

export const WaitForTool: ToolDefinition<typeof WaitForParameters> = {
  name: "wait_for",
  description:
    "Wait for a condition. At least one of `text` (appear), `textGone` (disappear), or `time` (sleep) is " +
    "required; they may be combined. Returns elapsed time and a fresh snapshot.",
  parameters: WaitForParameters,
}

export const GetCookiesParameters = Type.Object({
  tabId: Type.Optional(Type.Integer({ description: "Tab ID. Omit for the active tab.", minimum: 1 })),
})

export const GetCookiesTool: ToolDefinition<typeof GetCookiesParameters> = {
  name: "get_cookies",
  description:
    "Read cookies from the current session. Returns `host` (active page's URL host) and `cookies` (HTTP " +
    "Cookie-header string `key1=value1; key2=value2; ` — name/value pairs only, no Domain / Path / Secure / " +
    "HttpOnly; feed directly to an HTTP client).",
  parameters: GetCookiesParameters,
}

// ---------------------------------------------------------------------------
// Aggregates
// ---------------------------------------------------------------------------

/** Tools available on `BrowserController` (does not include the Playwright-only `run_code_unsafe`). */
export const BrowserControllerTools = {
  create_session: CreateSessionTool,
  close_session: CloseSessionTool,
  navigate: NavigateTool,
  navigate_back: NavigateBackTool,
  tabs: TabsTool,
  snapshot: SnapshotTool,
  get_text: GetTextTool,
  network_list: NetworkListTool,
  network_detail: NetworkDetailTool,
  click: ClickTool,
  click_text_by_xy: ClickTextByXyTool,
  scroll: ScrollTool,
  download: DownloadTool,
  drag: DragTool,
  fill_form: FillFormTool,
  upload_file: UploadFileTool,
  handle_dialog: HandleDialogTool,
  hover: HoverTool,
  press: PressTool,
  type: TypeTool,
  evaluate: EvaluateTool,
  screenshot: ScreenshotTool,
  wait_for: WaitForTool,
  get_cookies: GetCookiesTool,
} as const

/** Tools available on the Playwright backend (BrowserController + `run_code_unsafe`). */
export const PlaywrightControllerTools = {
  ...BrowserControllerTools,
  run_code_unsafe: RunCodeUnsafeTool,
} as const
