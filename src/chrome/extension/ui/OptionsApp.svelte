<script lang="ts">
  import { onMount } from "svelte"
  import {
    CircleCheck,
    ChevronDown,
    ChevronRight,
    Copy,
    Eye,
    EyeOff,
    ExternalLink,
    FileText,
    Lock,
    Plus,
    Save,
    ShieldCheck,
    SlidersHorizontal,
    Trash2,
    Upload,
    Wifi,
  } from "lucide-svelte"
  import DocBlock from "./DocBlock.svelte"
  import {
    DEFAULT_ENDPOINT,
    DEFAULT_HOST_ACCESS_MODE,
    DEFAULT_HOST_ACCESS_PATTERNS,
    DEFAULT_TASK_TYPE,
    type TaskTypeConfig,
    type HostAccessMode,
  } from "./lib/constants"
  import { normalizePatternsText } from "./lib/host-access"
  import {
    createTaskType,
    loadUiSettings,
    normalizeTaskTypes,
    saveTaskTypes,
    saveUiOptions,
    validateTaskTypes,
  } from "./lib/storage"

  type ActiveTab = "settings" | "protocol"
  type ToastType = "success" | "error" | "info"

  interface Toast {
    type: ToastType
    message: string
  }

  let activeTab: ActiveTab = "settings"
  let endpoint = DEFAULT_ENDPOINT
  let authKey = ""
  let authKeyVisible = false
  let clientId = ""
  let hostAccessMode: HostAccessMode = DEFAULT_HOST_ACCESS_MODE
  let hostAccessPatterns = DEFAULT_HOST_ACCESS_PATTERNS
  let taskTypes: TaskTypeConfig[] = [DEFAULT_TASK_TYPE]
  let expandedTaskTypeIds = new Set<string>([DEFAULT_TASK_TYPE.id])
  let importDialogOpen = false
  let importSource = ""
  let importingTaskTypes = false
  let saving = false
  let toast: Toast | undefined
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  const appIconUrl = chrome.runtime.getURL("icons/icon48.png")

  const helloMessage = `{
  "type": "browser-control.hello",
  "name": "browser-control-chrome-extension",
  "version": "0.2.0",
  "authKey": "...",
  "clientId": "..."
}`

  const requestMessage = `{
  "type": "browser-control.request",
  "id": "1",
  "method": "navigate",
  "args": {
    "url": "https://example.com"
  }
}`

  const resultMessage = `{
  "type": "browser-control.result",
  "id": "1",
  "result": {
    "...": "..."
  },
  "clientId": "..."
}`

  const errorMessage = `{
  "type": "browser-control.error",
  "id": "1",
  "error": {
    "code": "INVALID_ARGUMENT",
    "message": "url is required",
    "method": "navigate",
    "field": "url",
    "details": {}
  },
  "clientId": "..."
}`

  const syncCookiesMessage = `{
  "type": "browser-control.message",
  "id": "msg-1",
  "action": "sync_cookies",
  "payload": {
    "task_id": "task-lx9...",
    "url": "https://example.com/page",
    "host": "example.com",
    "limit": "仅用于完成当前登录态验证",
    "cookies": {
      "sid": "..."
    },
    "local_storage": {
      "token": "..."
    }
  }
}`

  const runTaskMessage = `{
  "type": "browser-control.message",
  "id": "msg-2",
  "action": "run_task",
  "payload": {
    "task_id": "task-lx9...",
    "url": "https://example.com/page",
    "task_type": "默认",
    "task_name": "登录流程",
    "description": "打开首页并找到登录入口",
    "background": false
  }
}`

  const taskSuccessMessage = `{
  "type": "browser-control.message",
  "id": "msg-2",
  "ok": true,
  "message": "正在执行"
}`

  const taskErrorMessage = `{
  "type": "browser-control.message",
  "id": "msg-2",
  "ok": false,
  "message": "当前页面无法同步 cookies"
}`

  onMount(() => {
    void init()
    return () => {
      if (toastTimer) clearTimeout(toastTimer)
    }
  })

  function handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && importDialogOpen) {
      closeImportTaskTypesDialog()
    }
  }

  async function init(): Promise<void> {
    try {
      const settings = await loadUiSettings()
      endpoint = settings.endpoint
      authKey = settings.authKey
      clientId = settings.clientId
      hostAccessMode = settings.hostAccessMode
      hostAccessPatterns = settings.hostAccessPatterns
      taskTypes = settings.taskTypes
      expandedTaskTypeIds = new Set([settings.taskTypes[0]?.id ?? DEFAULT_TASK_TYPE.id])
    } catch (err) {
      showStatus("error", `初始化失败: ${formatError(err)}`)
    }
  }

  async function saveOptions(): Promise<void> {
    const taskTypeError = validateTaskTypes(taskTypes)
    if (taskTypeError) {
      showStatus("error", taskTypeError)
      return
    }

    saving = true
    try {
      const settings = await saveUiOptions({
        endpoint,
        authKey,
        hostAccessMode,
        hostAccessPatterns,
      })
      endpoint = settings.endpoint
      authKey = settings.authKey
      clientId = settings.clientId
      hostAccessMode = settings.hostAccessMode
      hostAccessPatterns = settings.hostAccessPatterns
      taskTypes = await saveTaskTypes(taskTypes)
      showStatus("success", "设置已保存")
    } catch (err) {
      showStatus("error", `保存失败: ${formatError(err)}`)
    } finally {
      saving = false
    }
  }

  function normalizePatterns(): void {
    hostAccessPatterns = normalizePatternsText(hostAccessPatterns)
  }

  async function copyClientId(): Promise<void> {
    if (!clientId) {
      showStatus("error", "客户端 ID 暂未生成")
      return
    }
    try {
      await navigator.clipboard.writeText(clientId)
      showStatus("success", "客户端 ID 已复制")
    } catch (err) {
      showStatus("error", `复制失败: ${formatError(err)}`)
    }
  }

  async function openHomePage(): Promise<void> {
    try {
      await chrome.tabs.create({ url: endpointHomeUrl(endpoint) })
    } catch (err) {
      showStatus("error", `打开主页失败: ${formatError(err)}`)
    }
  }

  function endpointHomeUrl(value: string): string {
    const trimmed = value.trim()
    if (!trimmed) throw new Error("请先填写 WebSocket 地址")

    let target = trimmed
    if (target.startsWith("ws://")) target = `http://${target.slice(5)}`
    else if (target.startsWith("wss://")) target = `https://${target.slice(6)}`
    else if (!target.startsWith("http://") && !target.startsWith("https://")) {
      throw new Error("WebSocket 地址需要以 ws:// 或 wss:// 开头")
    }

    return new URL(target).href
  }

  function addTaskType(): void {
    const next = createTaskType(nextTaskTypeName(), "")
    taskTypes = [
      ...taskTypes,
      next,
    ]
    expandedTaskTypeIds = new Set([...expandedTaskTypeIds, next.id])
  }

  function openImportTaskTypesDialog(): void {
    importSource = ""
    importDialogOpen = true
  }

  function closeImportTaskTypesDialog(): void {
    if (importingTaskTypes) return
    importDialogOpen = false
    importSource = ""
  }

  async function confirmImportTaskTypes(): Promise<void> {
    const source = importSource.trim()
    if (!source) {
      showStatus("error", "请填写 JSON 或 URL")
      return
    }

    importingTaskTypes = true
    try {
      const raw = await readTaskTypeImportSource(source)
      const sourceItems = extractTaskTypeItems(raw)
      const imported = normalizeTaskTypes(sourceItems)
      const hasImportedDefault = sourceItems.some(isDefaultTaskTypeItem)
      const merged = mergeImportedTaskTypes(taskTypes, imported, hasImportedDefault)

      if (merged.addedCount === 0 && merged.updatedCount === 0) {
        throw new Error("没有新的任务类型可导入")
      }

      const taskTypeError = validateTaskTypes(merged.taskTypes)
      if (taskTypeError) throw new Error(taskTypeError)

      taskTypes = await saveTaskTypes(merged.taskTypes)
      expandedTaskTypeIds = new Set([...expandedTaskTypeIds, ...merged.expandedIds])
      importDialogOpen = false
      importSource = ""
      showStatus("success", importSummary(merged.addedCount, merged.updatedCount))
    } catch (err) {
      showStatus("error", `导入失败: ${formatError(err)}`)
    } finally {
      importingTaskTypes = false
    }
  }

  async function readTaskTypeImportSource(source: string): Promise<unknown> {
    if (isHttpUrl(source)) {
      const response = await fetch(source, {
        method: "GET",
        headers: { Accept: "application/json" },
      })
      if (!response.ok) throw new Error(`URL 请求失败：HTTP ${response.status}`)
      return response.json()
    }

    try {
      return JSON.parse(source)
    } catch {
      throw new Error("请输入合法 JSON，或以 http(s):// 开头的 URL")
    }
  }

  function extractTaskTypeItems(value: unknown, depth = 0): unknown[] {
    if (Array.isArray(value)) return value
    if (!isPlainObject(value) || depth > 2) {
      throw new Error("JSON 需要是任务类型数组，或包含 taskTypes/task_types 数组")
    }

    if (Array.isArray(value.taskTypes)) return value.taskTypes
    if (Array.isArray(value.task_types)) return value.task_types
    if (isTaskTypeLike(value)) return [value]
    if (value.data !== undefined) return extractTaskTypeItems(value.data, depth + 1)
    if (value.result !== undefined) return extractTaskTypeItems(value.result, depth + 1)

    throw new Error("JSON 需要是任务类型数组，或包含 taskTypes/task_types 数组")
  }

  function mergeImportedTaskTypes(
    current: TaskTypeConfig[],
    imported: TaskTypeConfig[],
    hasImportedDefault: boolean,
  ): {
    taskTypes: TaskTypeConfig[]
    addedCount: number
    updatedCount: number
    expandedIds: string[]
  } {
    const next = current.map((item) => ({ ...item }))
    const usedIds = new Set(next.map((item) => item.id))
    const expandedIds: string[] = []
    let addedCount = 0
    let updatedCount = 0

    if (hasImportedDefault) {
      const importedDefault = imported.find((item) => item.id === DEFAULT_TASK_TYPE.id)
      const defaultIndex = next.findIndex((item) => item.locked || item.id === DEFAULT_TASK_TYPE.id)
      if (importedDefault && defaultIndex >= 0 && next[defaultIndex].prompt !== importedDefault.prompt) {
        next[defaultIndex] = {
          ...next[defaultIndex],
          name: DEFAULT_TASK_TYPE.name,
          prompt: importedDefault.prompt,
          locked: true,
        }
        updatedCount += 1
        expandedIds.push(DEFAULT_TASK_TYPE.id)
      }
    }

    for (const item of imported) {
      if (item.id === DEFAULT_TASK_TYPE.id || item.locked) continue
      const name = item.name.trim()
      if (!name || name === DEFAULT_TASK_TYPE.name) continue

      const existingIndex = next.findIndex((candidate) => candidate.name.trim() === name)
      if (existingIndex >= 0) {
        const existing = next[existingIndex]
        if (!existing.locked && existing.prompt !== item.prompt) {
          next[existingIndex] = { ...existing, prompt: item.prompt }
          updatedCount += 1
          expandedIds.push(existing.id)
        }
        continue
      }

      const id = uniqueTaskTypeId(item.id, usedIds)
      usedIds.add(id)
      next.push({ id, name, prompt: item.prompt })
      expandedIds.push(id)
      addedCount += 1
    }

    return { taskTypes: next, addedCount, updatedCount, expandedIds }
  }

  function uniqueTaskTypeId(candidate: string, usedIds: Set<string>): string {
    const id = candidate.trim()
    return id && !usedIds.has(id) ? id : crypto.randomUUID()
  }

  function isHttpUrl(value: string): boolean {
    try {
      const url = new URL(value)
      return url.protocol === "http:" || url.protocol === "https:"
    } catch {
      return false
    }
  }

  function isPlainObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value)
  }

  function isTaskTypeLike(value: Record<string, unknown>): boolean {
    return typeof value.name === "string" || typeof value.prompt === "string" || typeof value.id === "string"
  }

  function isDefaultTaskTypeItem(value: unknown): boolean {
    return isPlainObject(value) && value.id === DEFAULT_TASK_TYPE.id
  }

  function importSummary(addedCount: number, updatedCount: number): string {
    const parts: string[] = []
    if (addedCount) parts.push(`新增 ${addedCount} 个`)
    if (updatedCount) parts.push(`更新 ${updatedCount} 个`)
    return `任务类型已导入：${parts.join("，")}`
  }

  function removeTaskType(id: string): void {
    taskTypes = taskTypes.filter((item) => item.locked || item.id !== id)
    expandedTaskTypeIds = new Set([...expandedTaskTypeIds].filter((itemId) => itemId !== id))
  }

  function updateTaskType(index: number, patch: Partial<TaskTypeConfig>): void {
    taskTypes = taskTypes.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      if (item.locked) {
        return {
          ...item,
          prompt: patch.prompt ?? item.prompt,
          name: DEFAULT_TASK_TYPE.name,
          locked: true,
        }
      }
      return {
        ...item,
        ...patch,
      }
    })
  }

  function nextTaskTypeName(): string {
    const base = "新任务类型"
    const names = new Set(taskTypes.map((item) => item.name.trim()).filter(Boolean))
    if (!names.has(base)) return base
    for (let i = 2; i < 100; i++) {
      const candidate = `${base} ${i}`
      if (!names.has(candidate)) return candidate
    }
    return `${base} ${Date.now().toString(36)}`
  }

  function toggleTaskType(id: string): void {
    const next = new Set(expandedTaskTypeIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedTaskTypeIds = next
  }

  function taskTypeSummary(item: TaskTypeConfig): string {
    const prompt = item.prompt.trim()
    if (!prompt) return "未配置预置任务提示词"
    return prompt.length > 56 ? `${prompt.slice(0, 56)}...` : prompt
  }

  function showStatus(type: ToastType, message: string): void {
    if (toastTimer) clearTimeout(toastTimer)
    toast = { type, message }
    toastTimer = setTimeout(() => {
      toast = undefined
      toastTimer = undefined
    }, 3000)
  }

  function formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  function tabClass(tab: ActiveTab): string {
    if (activeTab === tab) return "bg-bc-primary text-white"
    return "bg-transparent text-bc-muted hover:bg-bc-surface-soft hover:text-bc-text"
  }

  function toastClass(type: ToastType): string {
    if (type === "success") return "bg-bc-success-soft text-bc-success"
    if (type === "error") return "bg-bc-danger-soft text-bc-danger"
    return "bg-bc-info-soft text-bc-primary"
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="min-h-dvh bg-bc-bg text-bc-text">
  <header class="border-b border-bc-border bg-bc-surface">
    <div class="mx-auto flex max-w-5xl items-center gap-3 px-5 py-4">
      <img class="h-10 w-10 shrink-0 object-contain" src={appIconUrl} alt="" aria-hidden="true" draggable="false" />
      <div class="min-w-0 flex-1">
        <h1 class="text-base font-semibold">Browser Control 设置</h1>
        <p class="text-sm text-bc-muted">连接参数、主机策略与插件协议说明</p>
      </div>
    </div>
  </header>

  <main class="mx-auto flex max-w-5xl flex-col gap-5 px-5 py-5">
    <div class="inline-flex w-fit rounded-bc border border-bc-border bg-bc-surface p-1" role="tablist" aria-label="设置页导航">
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "settings"}
        class={`inline-flex h-10 items-center gap-2 rounded-[7px] px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary ${tabClass("settings")}`}
        onclick={() => activeTab = "settings"}
      >
        <SlidersHorizontal class="h-4 w-4" aria-hidden="true" />
        设置
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "protocol"}
        class={`inline-flex h-10 items-center gap-2 rounded-[7px] px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary ${tabClass("protocol")}`}
        onclick={() => activeTab = "protocol"}
      >
        <FileText class="h-4 w-4" aria-hidden="true" />
        开发协议
      </button>
    </div>

    {#if activeTab === "settings"}
      <section class="grid gap-5">
        <form class="flex flex-col gap-5" onsubmit={(event) => { event.preventDefault(); void saveOptions() }}>
          <section class="rounded-bc border border-bc-border bg-bc-surface p-5">
            <div class="mb-4 flex items-center gap-2">
              <Wifi class="h-4 w-4 text-bc-primary" aria-hidden="true" />
              <h2 class="text-sm font-semibold">连接设置</h2>
            </div>

            <div class="grid gap-4">
              <label class="flex flex-col gap-1.5">
                <span class="text-sm font-medium text-bc-muted">WebSocket 地址（baseUrl）</span>
                <div class="flex gap-2">
                  <input
                    class="mono h-11 min-w-0 flex-1 rounded-bc border border-bc-border bg-white px-3 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
                    type="text"
                    placeholder={DEFAULT_ENDPOINT}
                    autocomplete="off"
                    bind:value={endpoint}
                  />
                  <button
                    type="button"
                    class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-bc border border-bc-border bg-white text-bc-muted transition-colors hover:bg-bc-surface-soft hover:text-bc-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary"
                    title="前往主页"
                    aria-label="前往主页"
                    onclick={openHomePage}
                  >
                    <ExternalLink class="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </label>

              <div class="flex flex-col gap-1.5">
                <span class="text-sm font-medium text-bc-muted">鉴权密钥（可选）</span>
                <div class="flex gap-2">
                  <input
                    class="mono h-11 min-w-0 flex-1 rounded-bc border border-bc-border bg-white px-3 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
                    type={authKeyVisible ? "text" : "password"}
                    placeholder="留空则不鉴权"
                    autocomplete="new-password"
                    bind:value={authKey}
                  />
                  <button
                    type="button"
                    class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-bc border border-bc-border bg-white text-bc-muted transition-colors hover:bg-bc-surface-soft hover:text-bc-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary"
                    title={authKeyVisible ? "隐藏鉴权密钥" : "显示鉴权密钥"}
                    aria-label={authKeyVisible ? "隐藏鉴权密钥" : "显示鉴权密钥"}
                    onclick={() => authKeyVisible = !authKeyVisible}
                  >
                    {#if authKeyVisible}
                      <EyeOff class="h-4 w-4" aria-hidden="true" />
                    {:else}
                      <Eye class="h-4 w-4" aria-hidden="true" />
                    {/if}
                  </button>
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <span class="text-sm font-medium text-bc-muted">客户端 ID</span>
                <div class="flex gap-2">
                  <div class="mono flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-bc border border-bc-border bg-bc-surface-soft px-3 text-sm text-bc-text">
                    <span class={`truncate ${clientId ? "" : "text-bc-subtle"}`}>{clientId || "暂未生成"}</span>
                  </div>
                  <button
                    type="button"
                    class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-bc border border-bc-border bg-white text-bc-muted transition-colors hover:bg-bc-surface-soft hover:text-bc-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
                    title="复制客户端 ID"
                    aria-label="复制客户端 ID"
                    disabled={!clientId}
                    onclick={copyClientId}
                  >
                    <Copy class="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section class="rounded-bc border border-bc-border bg-bc-surface p-5">
            <div class="mb-4 flex items-center justify-between gap-3">
              <div class="flex items-center gap-2">
                <FileText class="h-4 w-4 text-bc-primary" aria-hidden="true" />
                <h2 class="text-sm font-semibold">任务类型</h2>
              </div>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="inline-flex h-9 items-center justify-center gap-2 rounded-bc border border-bc-border bg-white px-3 text-xs font-semibold text-bc-text transition-colors hover:bg-bc-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary"
                  onclick={openImportTaskTypesDialog}
                >
                  <Upload class="h-4 w-4" aria-hidden="true" />
                  导入
                </button>
                <button
                  type="button"
                  class="inline-flex h-9 items-center justify-center gap-2 rounded-bc border border-bc-border bg-white px-3 text-xs font-semibold text-bc-text transition-colors hover:bg-bc-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary"
                  onclick={addTaskType}
                >
                  <Plus class="h-4 w-4" aria-hidden="true" />
                  新增
                </button>
              </div>
            </div>

            <div class="grid gap-3">
              {#each taskTypes as item, index (item.id)}
                {@const isExpanded = expandedTaskTypeIds.has(item.id)}
                <div class="rounded-bc border border-bc-border bg-white p-3">
                  <div class="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      class="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-bc text-left transition-colors hover:bg-bc-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary"
                      aria-expanded={isExpanded}
                      aria-controls={`task-type-panel-${item.id}`}
                      onclick={() => toggleTaskType(item.id)}
                    >
                      <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-bc bg-bc-surface-soft text-bc-muted">
                        {#if isExpanded}
                          <ChevronDown class="h-4 w-4" aria-hidden="true" />
                        {:else}
                          <ChevronRight class="h-4 w-4" aria-hidden="true" />
                        {/if}
                      </span>
                      <span class="min-w-0 flex-1">
                        <span class="flex min-w-0 items-center gap-2">
                          {#if item.locked}
                            <Lock class="h-4 w-4 shrink-0 text-bc-muted" aria-hidden="true" />
                          {/if}
                          <span class="truncate text-sm font-semibold text-bc-text">{item.locked ? "默认任务类型" : item.name || "未命名任务类型"}</span>
                        </span>
                        <span class="mt-1 block truncate text-xs text-bc-muted">{taskTypeSummary(item)}</span>
                      </span>
                    </button>
                    {#if !item.locked}
                      <button
                        type="button"
                        class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-bc border border-bc-border bg-white text-bc-danger transition-colors hover:bg-bc-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-danger"
                        title="删除任务类型"
                        aria-label="删除任务类型"
                        onclick={() => removeTaskType(item.id)}
                      >
                        <Trash2 class="h-4 w-4" aria-hidden="true" />
                      </button>
                    {/if}
                  </div>

                  {#if isExpanded}
                    <div id={`task-type-panel-${item.id}`} class="mt-3 grid gap-3">
                      <label class="flex flex-col gap-1.5">
                        <span class="text-sm font-medium text-bc-muted">类型名称</span>
                        <input
                          class="h-11 rounded-bc border border-bc-border bg-white px-3 text-sm outline-none transition disabled:bg-bc-surface-soft disabled:text-bc-muted focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
                          type="text"
                          value={item.locked ? DEFAULT_TASK_TYPE.name : item.name}
                          disabled={item.locked}
                          oninput={(event) => updateTaskType(index, { name: event.currentTarget.value })}
                        />
                      </label>

                      <label class="flex flex-col gap-1.5">
                        <span class="text-sm font-medium text-bc-muted">预置任务提示词</span>
                        <textarea
                          class="min-h-24 resize-y rounded-bc border border-bc-border bg-white px-3 py-2 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
                          placeholder="选择该任务类型时，会自动填入侧栏任务描述"
                          value={item.prompt}
                          oninput={(event) => updateTaskType(index, { prompt: event.currentTarget.value })}
                        ></textarea>
                      </label>
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          </section>

          <section class="rounded-bc border border-bc-border bg-bc-surface p-5">
            <div class="mb-4 flex items-center gap-2">
              <ShieldCheck class="h-4 w-4 text-bc-success" aria-hidden="true" />
              <h2 class="text-sm font-semibold">主机控制策略</h2>
            </div>

            <div class="grid gap-4">
              <label class="flex flex-col gap-1.5">
                <span class="text-sm font-medium text-bc-muted">主机规则模式</span>
                <select
                  class="h-11 rounded-bc border border-bc-border bg-white px-3 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
                  bind:value={hostAccessMode}
                >
                  <option value="whitelist">白名单（仅命中时允许）</option>
                  <option value="blacklist">黑名单（命中后不允许）</option>
                </select>
              </label>

              <label class="flex flex-col gap-1.5">
                <span class="text-sm font-medium text-bc-muted">主机规则（每行一个）</span>
                <textarea
                  class="mono min-h-40 resize-y rounded-bc border border-bc-border bg-white px-3 py-2 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
                  placeholder={"*\nexample.com\n*.example.org\n10.0.0.1"}
                  bind:value={hostAccessPatterns}
                  onblur={normalizePatterns}
                ></textarea>
              </label>
            </div>
          </section>

          <div class="flex justify-end">
            <button
              type="submit"
              class="inline-flex h-11 items-center justify-center gap-2 rounded-bc bg-bc-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-[#125bc5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-60"
              disabled={saving}
            >
              {#if saving}
                <span class="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"></span>
              {:else}
                <Save class="h-4 w-4" aria-hidden="true" />
              {/if}
              保存设置
            </button>
          </div>
        </form>

      </section>
    {:else}
      <section class="grid gap-5">
        <section class="rounded-bc border border-bc-border bg-bc-surface p-5">
          <div class="mb-4 flex items-center gap-2">
            <Wifi class="h-4 w-4 text-bc-primary" aria-hidden="true" />
            <h2 class="text-sm font-semibold">控制协议：WebSocket</h2>
          </div>
          <div class="grid gap-4 text-sm leading-6 text-bc-muted">
            <p>插件 service worker 连接到设置中的 WebSocket baseUrl，并统一补齐 <code>/browser-control</code> 路径。鉴权信息会同时作为 query 参数和 hello 消息字段传递。</p>
            <div class="grid gap-3 lg:grid-cols-2">
              <DocBlock title="插件上线 hello" code={helloMessage} />
              <DocBlock title="控制器请求" code={requestMessage} />
              <DocBlock title="插件成功响应" code={resultMessage} />
              <DocBlock title="插件错误响应" code={errorMessage} />
            </div>
          </div>
        </section>

        <section class="rounded-bc border border-bc-border bg-bc-surface p-5">
          <div class="mb-4 flex items-center gap-2">
            <FileText class="h-4 w-4 text-bc-primary" aria-hidden="true" />
            <h2 class="text-sm font-semibold">任务协议：WebSocket message</h2>
          </div>
          <div class="grid gap-4 text-sm leading-6 text-bc-muted">
            <p>侧栏 UI 不再调用 HTTP 任务接口，而是经 service worker 复用当前 WebSocket 发送 <code>browser-control.message</code>。服务端应从 WebSocket 连接识别客户端，不从 payload 读取 clientId。响应使用相同 <code>id</code>，并返回 <code>{"{ ok: boolean, message?: string }"}</code>；<code>ok=false</code> 时侧栏展示错误消息。</p>
            <div class="grid gap-3 lg:grid-cols-2">
              <DocBlock title="sync_cookies 请求" code={syncCookiesMessage} />
              <DocBlock title="run_task 请求" code={runTaskMessage} />
              <DocBlock title="成功响应" code={taskSuccessMessage} />
              <DocBlock title="失败响应" code={taskErrorMessage} />
            </div>
          </div>
        </section>
      </section>
    {/if}
  </main>

  {#if toast}
    <div class="fixed right-4 top-4 z-10 w-[min(360px,calc(100vw-32px))]" role="status" aria-live="polite">
      <div class={`rounded-bc px-3 py-2 text-sm font-medium shadow-sm ${toastClass(toast.type)}`}>
        {toast.message}
      </div>
    </div>
  {/if}

  {#if importDialogOpen}
    <div
      class="fixed inset-0 z-20 flex items-center justify-center bg-black/30 px-4 py-6"
      role="presentation"
    >
      <div
        class="w-full max-w-xl rounded-bc border border-bc-border bg-bc-surface p-5 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-task-types-title"
        tabindex="-1"
      >
        <div class="mb-4 flex items-center gap-2">
          <Upload class="h-4 w-4 text-bc-primary" aria-hidden="true" />
          <h2 id="import-task-types-title" class="text-sm font-semibold">导入任务类型</h2>
        </div>

        <label class="flex flex-col gap-1.5">
          <span class="text-sm font-medium text-bc-muted">JSON 或 URL</span>
          <textarea
            class="mono min-h-52 resize-y rounded-bc border border-bc-border bg-white px-3 py-2 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20"
            placeholder={'[\n  { "name": "数据抓取", "prompt": "探索当前网页，找出业务数据" }\n]\n\nhttps://example.com/task-types.json'}
            bind:value={importSource}
          ></textarea>
        </label>

        <div class="mt-5 flex justify-end gap-2">
          <button
            type="button"
            class="inline-flex h-10 items-center justify-center rounded-bc border border-bc-border bg-white px-4 text-sm font-medium text-bc-text transition-colors hover:bg-bc-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
            disabled={importingTaskTypes}
            onclick={closeImportTaskTypesDialog}
          >
            取消
          </button>
          <button
            type="button"
            class="inline-flex h-10 items-center justify-center gap-2 rounded-bc bg-bc-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-[#125bc5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-60"
            disabled={importingTaskTypes || !importSource.trim()}
            onclick={confirmImportTaskTypes}
          >
            {#if importingTaskTypes}
              <span class="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"></span>
            {/if}
            确认导入
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
