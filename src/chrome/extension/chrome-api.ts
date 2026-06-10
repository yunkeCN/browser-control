/// <reference types="chrome" />

export type ChromeApi = typeof chrome

export type ChromeTab = chrome.tabs.Tab

export type ChromeDownloadItem = chrome.downloads.DownloadItem

export type ChromeDebuggee = chrome.debugger.Debuggee

export function getChromeApi(): ChromeApi {
  const api = typeof chrome === "undefined" ? undefined : chrome
  if (!api) throw new Error("Chrome extension API is unavailable")
  return api
}
