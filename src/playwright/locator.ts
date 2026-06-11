import type { Locator, Page } from "playwright"

import type { ElementInfo } from "../schemas/actions/common/index.js"
import { controllerError } from "../schemas/errors.js"
import { normalizeRef } from "./snapshot.js"

export type ElementTargetArgs = {
  target?: string
  element?: string
}

export type ResolvedLocator = {
  locator: Locator
  source: string
}

export async function resolveLocator(
  page: Page,
  args: ElementTargetArgs,
  method: string,
  required = true,
): Promise<ResolvedLocator | undefined> {
  const target = args.target?.trim()
  const element = args.element?.trim()

  if (!target && !element) {
    if (!required) return undefined
    throw controllerError("INVALID_ARGUMENT", method, "必须提供 target 或 element", { field: "target" })
  }

  const source = target ?? element!
  const locator = target ? locatorFromTarget(page, target) : page.locator(element!).first()

  try {
    if (await locator.count() === 0) {
      throw controllerError("TARGET_NOT_FOUND", method, `未找到目标元素: ${source}`, { field: target ? "target" : "element" })
    }
  } catch (error) {
    if (String(source).match(/^@?(f\d+)?e\d+$/)) {
      throw controllerError("STALE_TARGET", method, `ref ${source} 在当前页面不可用，请重新 snapshot`, { field: "target", cause: error })
    }
    if (error instanceof Error && error.name === "BrowserControllerError") throw error
    throw controllerError("TARGET_NOT_FOUND", method, `未找到目标元素: ${source}`, { field: target ? "target" : "element", cause: error })
  }

  return { locator, source }
}

export function locatorFromTarget(page: Page, target: string): Locator {
  const normalized = normalizeRef(target)
  if (/^(f\d+)?e\d+$/.test(normalized)) return page.locator(`aria-ref=${normalized}`).first()
  return page.locator(target).first()
}

export async function getElementInfo(locator: Locator): Promise<ElementInfo | undefined> {
  try {
    return await locator.evaluate((element) => {
      const xpathForElement = (target: any): string => {
        const parts: string[] = []
        let current: any = target
        while (current && current.nodeType === 1) {
          const tag = current.tagName.toLowerCase()
          let index = 1
          let sibling = current.previousElementSibling
          while (sibling) {
            if (sibling.tagName.toLowerCase() === tag) index++
            sibling = sibling.previousElementSibling
          }
          parts.unshift(`${tag}[${index}]`)
          current = current.parentElement
        }
        return `/${parts.join("/")}`
      }
      const item = element as any
      const rect = item.getBoundingClientRect()
      return {
        tag: item.tagName.toLowerCase(),
        xpath: xpathForElement(item),
        id: item.getAttribute("id") ?? undefined,
        className: item.getAttribute("class") ?? undefined,
        role: item.getAttribute("role") ?? undefined,
        text: (item.innerText || item.textContent || "").replace(/\s+/g, " ").trim().slice(0, 500),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        name: item.getAttribute("name") ?? undefined,
        type: item.type || undefined,
      }
    })
  } catch {
    return undefined
  }
}

export async function getActiveElementInfo(page: Page): Promise<ElementInfo | undefined> {
  try {
    return await page.evaluate(() => {
      const doc = (globalThis as any).document
      const active = doc.activeElement
      if (!active) return undefined
      const xpathForElement = (target: any): string => {
        const parts: string[] = []
        let current: any = target
        while (current && current.nodeType === 1) {
          const tag = current.tagName.toLowerCase()
          let index = 1
          let sibling = current.previousElementSibling
          while (sibling) {
            if (sibling.tagName.toLowerCase() === tag) index++
            sibling = sibling.previousElementSibling
          }
          parts.unshift(`${tag}[${index}]`)
          current = current.parentElement
        }
        return `/${parts.join("/")}`
      }
      const rect = active.getBoundingClientRect()
      return {
        tag: active.tagName.toLowerCase(),
        xpath: xpathForElement(active),
        id: active.getAttribute("id") ?? undefined,
        className: active.getAttribute("class") ?? undefined,
        role: active.getAttribute("role") ?? undefined,
        text: (active.innerText || active.textContent || "").replace(/\s+/g, " ").trim().slice(0, 500),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        name: active.getAttribute("name") ?? undefined,
        type: active.type || undefined,
      }
    })
  } catch {
    return undefined
  }
}

export async function getElementInfoAtPoint(page: Page, x: number, y: number): Promise<ElementInfo | undefined> {
  try {
    return await page.evaluate(({ pointX, pointY }) => {
      const doc = (globalThis as any).document
      const element = doc.elementFromPoint(pointX, pointY)
      if (!element) return undefined
      const xpathForElement = (target: any): string => {
        const parts: string[] = []
        let current: any = target
        while (current && current.nodeType === 1) {
          const tag = current.tagName.toLowerCase()
          let index = 1
          let sibling = current.previousElementSibling
          while (sibling) {
            if (sibling.tagName.toLowerCase() === tag) index++
            sibling = sibling.previousElementSibling
          }
          parts.unshift(`${tag}[${index}]`)
          current = current.parentElement
        }
        return `/${parts.join("/")}`
      }
      const rect = element.getBoundingClientRect()
      return {
        tag: element.tagName.toLowerCase(),
        xpath: xpathForElement(element),
        id: element.getAttribute("id") ?? undefined,
        className: element.getAttribute("class") ?? undefined,
        role: element.getAttribute("role") ?? undefined,
        text: (element.innerText || element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 500),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        name: element.getAttribute("name") ?? undefined,
        type: element.type || undefined,
      }
    }, { pointX: x, pointY: y })
  } catch {
    return undefined
  }
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
