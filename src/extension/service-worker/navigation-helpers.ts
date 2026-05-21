// ─── Helpers ─────────────────────────────────────────────────────────

export function getNavigationTimeoutMs(timeoutMs) {
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 60000) : 15000;
}

export function isNavigationCompletionCandidate(tab, options: any = {}) {
  const { expectedUrl = null, previousUrl = null, sawLoading = false } = options;
  const currentUrl = tab?.url || '';
  if (!tab || tab.status !== 'complete') return false;
  if (!currentUrl || currentUrl === 'about:blank') return false;
  if (sawLoading) return true;
  if (!expectedUrl) return true;
  if (currentUrl !== previousUrl) return true;
  return false;
}

export async function updateTabAndWaitForLoad(tabId, updateProperties, options: any = {}) {
  const timeoutMs = getNavigationTimeoutMs(options.timeoutMs);
  const expectedUrl = options.expectedUrl || updateProperties?.url || null;
  const previousTab = await chrome.tabs.get(tabId).catch(() => null);
  const previousUrl = previousTab?.url || null;
  let latestTab = previousTab || { id: tabId };
  let sawLoading = false;
  let settled = false;
  let timeout = null;
  let listener = null;
  let settleLoad = null;

  const finish = (result) => {
    if (settled) return;
    settled = true;
    if (timeout) clearTimeout(timeout);
    if (listener) chrome.tabs.onUpdated.removeListener(listener);
    settleLoad(result);
  };

  const loadPromise = new Promise<any>((resolve) => {
    settleLoad = resolve;
    listener = (updatedTabId, changeInfo, updatedTab) => {
      if (updatedTabId !== tabId) return;
      if (updatedTab) latestTab = updatedTab;
      if (changeInfo.status === 'loading') sawLoading = true;
      if (changeInfo.status === 'complete' && isNavigationCompletionCandidate(latestTab, {
        expectedUrl,
        previousUrl,
        sawLoading
      })) {
        finish({ complete: true, timedOut: false, timeoutMs });
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    timeout = setTimeout(() => {
      finish({ complete: false, timedOut: true, timeoutMs });
    }, timeoutMs);
  });

  try {
    latestTab = await chrome.tabs.update(tabId, updateProperties);
    if (isNavigationCompletionCandidate(latestTab, { expectedUrl, previousUrl, sawLoading })) {
      finish({ complete: true, timedOut: false, timeoutMs });
    }
  } catch (error) {
    finish({ complete: false, timedOut: false, timeoutMs });
    throw error;
  }

  const load = await loadPromise;
  latestTab = await chrome.tabs.get(tabId).catch(() => latestTab);
  return {
    ...load,
    id: latestTab?.id || tabId,
    tab: latestTab || { id: tabId },
    previousUrl
  };
}
