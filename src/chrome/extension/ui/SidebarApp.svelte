<script lang="ts">
  import { onMount } from "svelte"
  import {
    Cookie,
    ExternalLink,
    Loader2,
    Play,
    RefreshCw,
    Settings,
    ShieldAlert,
    Wifi,
    WifiOff,
    X,
  } from "lucide-svelte"
  import {
    DEFAULT_AUTO_CONNECT,
    DEFAULT_ENDPOINT,
    DEFAULT_HOST_ACCESS_MODE,
    DEFAULT_HOST_ACCESS_PATTERNS,
    HOST_ACCESS_DEFAULT_WARNING_DISMISSED_KEY,
    DEFAULT_TASK_TYPE,
    type HostAccessMode,
    type TaskTypeConfig,
  } from "./lib/constants"
  import { currentHostAccess, isHostAccessPolicyOpenAll } from "./lib/host-access"
  import { applyStorageChange, loadUiSettings, type UiSettings } from "./lib/storage"
  import {
    authHeaders,
    createRunTaskPayload,
    createSyncCookiesPayload,
    getUrlHost,
    httpOrigin,
    readPageStorage,
    readTaskApiResponse,
  } from "./lib/task"

  type StatusState = "connected" | "connecting" | "disconnected"
  type ToastType = "success" | "error" | "info"

  interface Toast {
    type: ToastType
    message: string
  }

  interface StatusResponse {
    connected?: boolean
    autoConnect?: boolean
  }

  interface ActiveTabInfo {
    id: number
    url: string
  }

  let settings: UiSettings = {
    endpoint: DEFAULT_ENDPOINT,
    authKey: "",
    clientId: "",
    autoConnect: DEFAULT_AUTO_CONNECT,
    hostAccessMode: DEFAULT_HOST_ACCESS_MODE,
    hostAccessPatterns: DEFAULT_HOST_ACCESS_PATTERNS,
    hostAccessDefaultWarningDismissed: false,
    taskTypes: [DEFAULT_TASK_TYPE],
  }
  let currentUrl = ""
  let currentUrlText = "加载中..."
  let currentUrlMuted = true
  let selectedTaskTypeId = DEFAULT_TASK_TYPE.id
  let taskName = ""
  let taskDescription = ""
  let background = false
  let cookieLimit = ""
  let syncDialogOpen = false
  let loading = false
  let reconnecting = false
  let connectionState: StatusState = "connecting"
  let connectionText = "连接中..."
  let toast: Toast | undefined
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  let urlRefreshTimer: ReturnType<typeof setInterval> | undefined
  let statusPollTimer: ReturnType<typeof setInterval> | undefined

  let hostAccessResult = { allowed: true, message: "" }
  let currentHostAllowed = true
  let actionsDisabled = false
  let currentHost = ""
  let selectedTaskType: TaskTypeConfig = DEFAULT_TASK_TYPE
  let installWarningVisible = false
  const appIconUrl = chrome.runtime.getURL("icons/icon48.png")

  $: hostAccessResult = currentHostAccess(
    currentUrl,
    settings.hostAccessMode,
    settings.hostAccessPatterns,
  )
  $: currentHostAllowed = hostAccessResult.allowed
  $: currentHost = getUrlHost(currentUrl)
  $: selectedTaskType = settings.taskTypes.find((item) => item.id === selectedTaskTypeId) ?? settings.taskTypes[0] ?? DEFAULT_TASK_TYPE
  $: actionsDisabled = loading || !currentHostAllowed
  $: installWarningVisible = !settings.hostAccessDefaultWarningDismissed
    && isHostAccessPolicyOpenAll(settings.hostAccessMode, settings.hostAccessPatterns)

  onMount(() => {
    void init()
    return dispose
  })

  async function init(): Promise<void> {
    try {
      settings = await loadUiSettings()
      selectedTaskTypeId = settings.taskTypes[0]?.id ?? DEFAULT_TASK_TYPE.id
      taskDescription = settings.taskTypes[0]?.prompt ?? ""
      chrome.storage.onChanged.addListener(handleStorageChanged)
      chrome.tabs.onUpdated.addListener(handleTabUpdated)
      chrome.tabs.onActivated.addListener(handleTabActivated)

      await refreshCurrentUrl()
      urlRefreshTimer = setInterval(refreshCurrentUrl, 2000)

      await pollConnectionStatus()
      statusPollTimer = setInterval(pollConnectionStatus, 1500)
    } catch (err) {
      console.error("Sidebar init failed:", err)
      currentUrlText = "初始化失败"
      currentUrlMuted = true
      applyStatus("disconnected", "异常")
      showStatus("error", `初始化失败: ${formatError(err)}`)
    }
  }

  function handleStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
    if (area !== "local") return
    settings = applyStorageChange(settings, changes)
    if (!settings.taskTypes.some((item) => item.id === selectedTaskTypeId)) {
      selectedTaskTypeId = settings.taskTypes[0]?.id ?? DEFAULT_TASK_TYPE.id
      taskDescription = settings.taskTypes[0]?.prompt ?? ""
    }
  }

  function handleTabUpdated(_id: number, changeInfo: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab): void {
    if (changeInfo.url && tab.active) setCurrentUrl(changeInfo.url)
  }

  async function handleTabActivated(activeInfo: chrome.tabs.TabActiveInfo): Promise<void> {
    try {
      const tab = await chrome.tabs.get(activeInfo.tabId)
      if (tab.url) setCurrentUrl(tab.url)
    } catch {
      // The tab can disappear while the side panel is open.
    }
  }

  function setCurrentUrl(url: string): void {
    currentUrl = url
    currentUrlText = url
    currentUrlMuted = false
  }

  async function refreshCurrentUrl(): Promise<void> {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (tab?.url) {
        setCurrentUrl(tab.url)
      } else {
        currentUrl = ""
        currentUrlText = "未识别到活动标签页"
        currentUrlMuted = true
      }
    } catch {
      // Keep the previous visible state if Chrome rejects the query transiently.
    }
  }

  function applyStatus(state: StatusState, text: string): void {
    connectionState = state
    connectionText = text
  }

  async function pollConnectionStatus(): Promise<void> {
    try {
      const resp = await chrome.runtime.sendMessage({ type: "bc.status" }) as StatusResponse | undefined
      if (typeof resp?.autoConnect === "boolean" && resp.autoConnect !== settings.autoConnect) {
        settings = { ...settings, autoConnect: resp.autoConnect }
      }
      if (resp?.connected) applyStatus("connected", "已连接")
      else if (resp?.autoConnect === false || !settings.autoConnect) applyStatus("disconnected", "自动连接关")
      else applyStatus("disconnected", "未连接")
    } catch {
      if (settings.autoConnect) applyStatus("connecting", "重试中")
      else applyStatus("disconnected", "自动连接关")
    }
  }

  async function handleAutoConnectChange(event: Event): Promise<void> {
    const enabled = event.currentTarget instanceof HTMLInputElement
      ? event.currentTarget.checked
      : DEFAULT_AUTO_CONNECT
    const previous = settings.autoConnect
    settings = { ...settings, autoConnect: enabled }
    applyStatus(enabled ? "connecting" : "disconnected", enabled ? "连接中" : "自动连接关")
    try {
      await chrome.storage.local.set({ autoConnect: enabled })
      showStatus("info", enabled ? "已开启自动连接" : "已关闭自动连接")
      await pollConnectionStatus()
    } catch (err) {
      settings = { ...settings, autoConnect: previous }
      showStatus("error", `保存自动连接设置失败: ${formatError(err)}`)
      await pollConnectionStatus()
    }
  }

  async function handleReconnect(): Promise<void> {
    applyStatus("connecting", "重连中")
    reconnecting = true
    try {
      await chrome.runtime.sendMessage({ type: "bc.restart" })
      showStatus("info", "已请求重新建立连接")
    } catch (err) {
      showStatus("error", `重连失败: ${formatError(err)}`)
    } finally {
      reconnecting = false
      await pollConnectionStatus()
    }
  }

  async function openOptionsPage(): Promise<void> {
    try {
      await chrome.runtime.openOptionsPage()
    } catch {
      showStatus("error", "打开设置页失败")
    }
  }

  async function handleInstallWarningSettings(): Promise<void> {
    await dismissInstallWarning()
    await openOptionsPage()
  }

  async function dismissInstallWarning(): Promise<void> {
    const previous = settings.hostAccessDefaultWarningDismissed
    settings = { ...settings, hostAccessDefaultWarningDismissed: true }
    try {
      await chrome.storage.local.set({ [HOST_ACCESS_DEFAULT_WARNING_DISMISSED_KEY]: true })
    } catch (err) {
      settings = { ...settings, hostAccessDefaultWarningDismissed: previous }
      showStatus("error", `保存忽略状态失败: ${formatError(err)}`)
    }
  }

  function handleTaskTypeChange(): void {
    const selected = settings.taskTypes.find((item) => item.id === selectedTaskTypeId)
    taskDescription = selected?.prompt ?? ""
  }

  function openSyncCookiesDialog(): void {
    if (loading) return
    if (!currentHostAllowed) {
      showStatus("error", hostAccessResult.message || "当前页面未通过主机控制策略")
      return
    }
    if (!currentHost) {
      showStatus("error", "当前页面无法解析 host，不能同步 cookies")
      return
    }
    syncDialogOpen = true
  }

  function closeSyncCookiesDialog(): void {
    if (loading) return
    syncDialogOpen = false
  }

  async function handleSyncCookies(): Promise<void> {
    if (loading) return
    if (!currentHostAllowed) {
      showStatus("error", hostAccessResult.message || "当前页面未通过主机控制策略")
      return
    }
    if (!currentHost) {
      showStatus("error", "当前页面无法解析 host，不能同步 cookies")
      return
    }
    loading = true
    clearStatus()

    try {
      const tab = await getActiveTabInfo()
      if (!tab) return

      const result = await syncCookiesForTab(tab, cookieLimit)
      if (!result.ok) {
        showStatus("error", result.message || "未知错误")
        return
      }

      syncDialogOpen = false
      showStatus("success", result.message || "同步成功")
    } catch (err) {
      showStatus("error", `同步 cookies 异常: ${formatError(err)}`)
    } finally {
      loading = false
    }
  }

  function handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && syncDialogOpen && !loading) {
      syncDialogOpen = false
    }
  }

  async function handleRunTask(): Promise<void> {
    if (loading) return
    if (!currentHostAllowed) {
      showStatus("error", hostAccessResult.message || "当前页面未通过主机控制策略")
      return
    }
    loading = true
    clearStatus()

    try {
      const tab = await getActiveTabInfo()
      if (!tab) return

      if (background) {
        if (!getUrlHost(tab.url)) {
          showStatus("error", "当前页面无法解析 host，不能同步 cookies")
          return
        }

        const syncResult = await syncCookiesForTab(tab, "")
        if (!syncResult.ok) {
          showStatus("error", syncResult.message || "未知错误")
          return
        }
      }

      const payload = createRunTaskPayload(tab.url, selectedTaskType.name, taskName, taskDescription, background)
      const resp = await fetch(`${httpOrigin(settings.endpoint)}/run_task`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(settings.authKey, settings.clientId) },
        body: JSON.stringify(payload),
      })

      const result = await readTaskApiResponse(resp)
      if (!result.ok) {
        showStatus("error", result.message || "未知错误")
        return
      }

      showStatus("success", result.message || "正在执行")
    } catch (err) {
      showStatus("error", `运行任务失败: ${formatError(err)}`)
    } finally {
      loading = false
    }
  }

  async function getActiveTabInfo(): Promise<ActiveTabInfo | undefined> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (typeof tab?.id !== "number" || !tab.url) {
      showStatus("error", "无法获取当前标签页信息")
      return undefined
    }
    return { id: tab.id, url: tab.url }
  }

  async function syncCookiesForTab(tab: ActiveTabInfo, limit: string): Promise<{ ok: boolean; message: string }> {
    const storage = await readPageStorage(tab.id, tab.url)
    const payload = createSyncCookiesPayload(tab.url, limit, storage)

    const resp = await fetch(`${httpOrigin(settings.endpoint)}/sync_cookies`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(settings.authKey, settings.clientId) },
      body: JSON.stringify(payload),
    })

    return readTaskApiResponse(resp)
  }

  function showStatus(type: ToastType, message: string): void {
    if (toastTimer) clearTimeout(toastTimer)
    toast = { type, message }
    toastTimer = setTimeout(() => {
      toast = undefined
      toastTimer = undefined
    }, 5000)
  }

  function clearStatus(): void {
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = undefined
    toast = undefined
  }

  function formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  function statusPillClass(state: StatusState): string {
    if (state === "connected") return "border-transparent bg-bc-success-soft text-bc-success"
    if (state === "disconnected") return "border-transparent bg-bc-danger-soft text-bc-danger"
    return "border-bc-border bg-bc-surface-soft text-bc-muted"
  }

  function statusDotClass(state: StatusState): string {
    if (state === "connected") return "bg-bc-success shadow-[0_0_0_3px_rgba(22,135,84,0.16)]"
    if (state === "disconnected") return "bg-bc-danger"
    return "bg-bc-warning animate-pulse"
  }

  function toastClass(type: ToastType): string {
    if (type === "success") return "bg-bc-success-soft text-bc-success"
    if (type === "error") return "bg-bc-danger-soft text-bc-danger"
    return "bg-bc-info-soft text-bc-primary"
  }

  function dispose(): void {
    if (urlRefreshTimer) clearInterval(urlRefreshTimer)
    if (statusPollTimer) clearInterval(statusPollTimer)
    if (toastTimer) clearTimeout(toastTimer)
    chrome.storage.onChanged.removeListener(handleStorageChanged)
    chrome.tabs.onUpdated.removeListener(handleTabUpdated)
    chrome.tabs.onActivated.removeListener(handleTabActivated)
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="flex h-dvh min-h-[520px] flex-col bg-bc-bg text-bc-text">
  <header class="flex min-h-16 items-center gap-3 border-b border-bc-border bg-bc-surface px-4">
    <img class="h-10 w-10 shrink-0 object-contain" src={appIconUrl} alt="" aria-hidden="true" draggable="false" />
    <div class="min-w-0 flex-1">
      <h1 class="truncate text-sm font-semibold">Browser Control</h1>
      <p class="truncate text-xs text-bc-muted">Chrome 插件控制台</p>
    </div>
    <label class="inline-flex h-8 shrink-0 items-center gap-2 rounded-full border border-bc-border bg-bc-surface-soft px-2 text-xs font-medium text-bc-muted" title="控制 service worker 是否自动连接服务">
      <span class="hidden sm:inline">自动连接</span>
      <input
        class="peer sr-only"
        type="checkbox"
        checked={settings.autoConnect}
        onchange={handleAutoConnectChange}
      />
      <span class={`relative h-5 w-9 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-bc-primary peer-focus-visible:ring-offset-2 ${settings.autoConnect ? "bg-bc-primary" : "bg-bc-border-strong"}`}>
        <span class={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${settings.autoConnect ? "translate-x-4" : "translate-x-0"}`}></span>
      </span>
    </label>
    <span class={`inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-medium ${statusPillClass(connectionState)}`} title="后台 WebSocket 连接状态">
      <span class={`h-2 w-2 rounded-full ${statusDotClass(connectionState)}`}></span>
      {#if connectionState === "connected"}
        <Wifi class="h-3.5 w-3.5" aria-hidden="true" />
      {:else if connectionState === "disconnected"}
        <WifiOff class="h-3.5 w-3.5" aria-hidden="true" />
      {:else}
        <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      {/if}
      <span>{connectionText}</span>
    </span>
  </header>

  <div class="flex gap-2 border-b border-bc-border bg-bc-surface px-4 py-3">
    <button
      type="button"
      class="inline-flex h-11 w-11 items-center justify-center rounded-bc border border-bc-border bg-bc-surface text-bc-muted transition-colors hover:border-bc-border-strong hover:bg-bc-surface-soft hover:text-bc-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
      title="打开插件设置"
      aria-label="打开插件设置"
      onclick={openOptionsPage}
    >
      <Settings class="h-5 w-5" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-bc border border-bc-border bg-bc-surface text-sm font-medium text-bc-success transition-colors hover:border-bc-border-strong hover:bg-bc-success-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-success disabled:cursor-not-allowed disabled:opacity-50"
      title="同步当前页面 cookies / localStorage"
      disabled={actionsDisabled || !currentHost}
      onclick={openSyncCookiesDialog}
    >
      <Cookie class="h-4 w-4" aria-hidden="true" />
      同步 cookies
    </button>
    <button
      type="button"
      class="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-bc border border-bc-border bg-bc-surface text-sm font-medium text-bc-text transition-colors hover:border-bc-border-strong hover:bg-bc-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
      disabled={reconnecting}
      onclick={handleReconnect}
    >
      {#if reconnecting}
        <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
      {:else}
        <RefreshCw class="h-4 w-4" aria-hidden="true" />
      {/if}
      重连
    </button>
  </div>

  <main class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
    <section class="rounded-bc border border-bc-border bg-bc-surface p-3">
      <div class="mb-1 flex items-center gap-2 text-xs font-semibold text-bc-muted">
        <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />
        当前页面
      </div>
      <div class={`mono max-h-12 overflow-hidden text-xs leading-5 break-all ${currentUrlMuted ? "text-bc-subtle italic" : "text-bc-text"}`}>
        {currentUrlText}
      </div>
    </section>

    {#if installWarningVisible}
      <section class="rounded-bc border border-[#f0c96a] bg-bc-warning-soft p-3 text-sm text-bc-warning">
        <div class="mb-2 flex items-center gap-2 font-semibold">
          <ShieldAlert class="h-4 w-4" aria-hidden="true" />
          默认允许控制所有页面
        </div>
        <p class="mb-3 text-xs leading-5">当前主机策略是白名单 *，表示所有 host 都允许被控制。建议进入设置页收敛白名单范围。</p>
        <div class="flex gap-2">
          <button
            type="button"
            class="inline-flex h-10 flex-1 items-center justify-center rounded-bc bg-[#e8b12e] px-3 text-xs font-semibold text-[#3f2a03] transition-colors hover:bg-[#dca31e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a15c00]"
            onclick={handleInstallWarningSettings}
          >
            去设置
          </button>
          <button
            type="button"
            class="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-bc border border-[#dfc475] bg-white/70 px-3 text-xs font-semibold text-bc-warning transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a15c00]"
            onclick={dismissInstallWarning}
          >
            <X class="h-3.5 w-3.5" aria-hidden="true" />
            忽略
          </button>
        </div>
      </section>
    {/if}

    <section class="flex flex-col gap-3">
      <div class="flex items-center justify-between">
        <h2 class="text-xs font-semibold uppercase text-bc-muted">任务</h2>
        {#if loading}
          <span class="inline-flex items-center gap-1 text-xs text-bc-muted">
            <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            提交中
          </span>
        {/if}
      </div>

      {#if !currentHostAllowed}
        <div class="rounded-bc bg-bc-danger-soft px-3 py-2 text-xs font-medium leading-5 text-bc-danger">
          {hostAccessResult.message}
        </div>
      {/if}

      <fieldset class="flex flex-col gap-4 rounded-bc border border-bc-border bg-bc-surface p-3 disabled:opacity-60" disabled={!currentHostAllowed}>
        <section class="flex flex-col gap-3 rounded-bc border border-bc-border bg-white p-3">
          <div class="mb-3 flex items-start gap-3">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-bc bg-bc-primary-soft text-bc-primary">
              <Play class="h-5 w-5" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
              <h3 class="text-sm font-semibold text-bc-text">运行任务</h3>
              <p class="mt-1 text-xs leading-5 text-bc-muted">提交当前页面任务，后台探索由开关控制。</p>
            </div>
          </div>

          <label class="flex flex-col gap-1.5">
            <span class="text-xs font-medium text-bc-muted">任务类型</span>
            <select
              class="h-11 rounded-bc border border-bc-border bg-white px-3 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20 disabled:cursor-not-allowed"
              bind:value={selectedTaskTypeId}
              onchange={handleTaskTypeChange}
            >
              {#each settings.taskTypes as item}
                <option value={item.id}>{item.name}</option>
              {/each}
            </select>
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="text-xs font-medium text-bc-muted">任务名称（可选）</span>
            <input
              class="h-11 rounded-bc border border-bc-border bg-white px-3 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20 disabled:cursor-not-allowed"
              type="text"
              placeholder="例如：登录流程"
              bind:value={taskName}
            />
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="text-xs font-medium text-bc-muted">任务描述（可选）</span>
            <textarea
              class="min-h-24 resize-y rounded-bc border border-bc-border bg-white px-3 py-2 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20 disabled:cursor-not-allowed"
              placeholder="例如：打开首页，找到登录按钮并点击..."
              bind:value={taskDescription}
            ></textarea>
          </label>

          <label class="flex min-h-11 items-center justify-between gap-3 rounded-bc bg-bc-surface-soft px-3 py-2">
            <span class="min-w-0">
              <span class="block text-xs font-medium text-bc-text">后台探索</span>
              <span class="mt-0.5 block text-xs text-bc-muted">默认关闭；开启后由后台探索任务。</span>
            </span>
            <input
              class="h-5 w-5 accent-bc-primary"
              type="checkbox"
              bind:checked={background}
            />
          </label>

          <button
            type="button"
            class="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-bc bg-bc-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-[#125bc5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
            disabled={actionsDisabled}
            onclick={handleRunTask}
          >
            {#if loading}
              <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
            {:else}
              <Play class="h-4 w-4" aria-hidden="true" />
            {/if}
            运行任务
          </button>
        </section>
      </fieldset>
    </section>

    {#if toast}
      <div class={`rounded-bc px-3 py-2 text-xs font-medium leading-5 ${toastClass(toast.type)}`} role="status" aria-live="polite">
        {toast.message}
      </div>
    {/if}
  </main>

  {#if syncDialogOpen}
    <div class="fixed inset-0 z-20 flex items-center bg-black/30 px-4 py-6">
      <div
        class="w-full rounded-bc border border-bc-border bg-bc-surface p-4 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-cookies-title"
      >
        <div class="mb-4 flex items-start gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-bc bg-bc-success-soft text-bc-success">
            <Cookie class="h-5 w-5" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 id="sync-cookies-title" class="text-sm font-semibold text-bc-text">同步 cookies</h2>
            <p class="mt-1 text-xs leading-5 text-bc-muted">确认后同步当前页面 cookies / localStorage 到后台。</p>
          </div>
          <button
            type="button"
            class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-bc border border-bc-border bg-white text-bc-muted transition-colors hover:bg-bc-surface-soft hover:text-bc-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
            title="关闭"
            aria-label="关闭同步 cookies 弹窗"
            disabled={loading}
            onclick={closeSyncCookiesDialog}
          >
            <X class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div class="mb-3 rounded-bc bg-bc-surface-soft px-3 py-2">
          <div class="text-xs font-medium text-bc-muted">当前 host</div>
          <div class={`mono mt-1 break-all text-xs ${currentHost ? "text-bc-text" : "text-bc-danger"}`}>
            {currentHost || "无法解析当前页面 host"}
          </div>
        </div>

        <label class="flex flex-col gap-1.5">
          <span class="text-xs font-medium text-bc-muted">使用限制（可选）</span>
          <textarea
            class="min-h-24 resize-y rounded-bc border border-bc-border bg-white px-3 py-2 text-sm outline-none transition focus:border-bc-primary focus:ring-2 focus:ring-bc-primary/20 disabled:cursor-not-allowed"
            placeholder="例如：仅用于完成当前登录态验证，不得用于访问账号设置或资金相关页面"
            disabled={loading}
            bind:value={cookieLimit}
          ></textarea>
        </label>

        <div class="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            class="inline-flex h-11 items-center justify-center rounded-bc border border-bc-border bg-white px-4 text-sm font-semibold text-bc-text transition-colors hover:bg-bc-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-primary disabled:cursor-not-allowed disabled:opacity-50"
            disabled={loading}
            onclick={closeSyncCookiesDialog}
          >
            取消
          </button>
          <button
            type="button"
            class="inline-flex h-11 items-center justify-center gap-2 rounded-bc bg-bc-success px-4 text-sm font-semibold text-white transition-colors hover:bg-[#137449] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bc-success disabled:cursor-not-allowed disabled:opacity-50"
            disabled={actionsDisabled || !currentHost}
            onclick={handleSyncCookies}
          >
            {#if loading}
              <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
            {:else}
              <Cookie class="h-4 w-4" aria-hidden="true" />
            {/if}
            确认同步
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
