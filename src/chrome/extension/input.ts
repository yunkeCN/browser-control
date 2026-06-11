import type { CdpSession } from "./cdp-transport.js"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type MouseClickOptions = {
  button?: "left" | "middle" | "right"
  clickCount?: number
  modifiers?: string[]
}

export type KeyPressOptions = {
  modifiers?: string[]
}

// ---------------------------------------------------------------------------
// Modifier helpers
// ---------------------------------------------------------------------------

/** Convert modifier string array to CDP bitmask (1=Alt, 2=Ctrl, 4=Meta, 8=Shift). */
function toModifierMask(modifiers: string[] | undefined): number {
  if (!modifiers?.length) return 0
  const set = new Set(modifiers.map((m) => m.toLowerCase()))
  let mask = 0
  if (set.has("alt")) mask |= 1
  if (set.has("control") || set.has("ctrl")) mask |= 2
  if (set.has("meta")) mask |= 4
  if (set.has("shift")) mask |= 8
  return mask
}

/** Mouse button → CDP button name & bitmask. */
function mouseButtonInfo(button: string | undefined): { name: "left" | "middle" | "right" | "none"; mask: number } {
  switch (button) {
    case "middle": return { name: "middle", mask: 4 }
    case "right": return { name: "right", mask: 2 }
    default: return { name: "left", mask: 1 }
  }
}

// ---------------------------------------------------------------------------
// Mouse events
// ---------------------------------------------------------------------------

/**
 * Dispatch a full mouse‑click sequence via CDP Input domain.
 *
 * Sequence: mousePressed → mouseReleased, repeated for clickCount.
 */
export async function cdpClick(
  session: CdpSession,
  x: number,
  y: number,
  options: MouseClickOptions = {},
): Promise<void> {
  const { name: button, mask } = mouseButtonInfo(options.button)
  const modifiers = toModifierMask(options.modifiers)
  const clickCount = Math.max(1, options.clickCount ?? 1)

  for (let i = 0; i < clickCount; i++) {
    const detail = i + 1
    await session.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x, y, button, buttons: mask, clickCount: detail, modifiers,
    })
    await session.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x, y, button, buttons: 0, clickCount: detail, modifiers,
    })
  }
}

/** Move the mouse cursor to (x, y) without clicking. */
export async function cdpMouseMove(
  session: CdpSession,
  x: number,
  y: number,
  modifiers?: string[],
): Promise<void> {
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x, y,
    button: "none",
    buttons: 0,
    modifiers: toModifierMask(modifiers),
  })
}

/** Dispatch a mouse-wheel (scroll) event. */
export async function cdpScroll(
  session: CdpSession,
  x: number,
  y: number,
  deltaX: number,
  deltaY: number,
  modifiers?: string[],
): Promise<void> {
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x, y,
    deltaX, deltaY,
    button: "none",
    buttons: 0,
    modifiers: toModifierMask(modifiers),
  })
}

/** Full drag sequence: press → move → release. */
export async function cdpDrag(
  session: CdpSession,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  options: { button?: "left" | "middle" | "right"; modifiers?: string[]; steps?: number } = {},
): Promise<void> {
  const { name: button, mask } = mouseButtonInfo(options.button ?? "left")
  const modifiers = toModifierMask(options.modifiers)
  const steps = Math.max(1, options.steps ?? 10)

  // press
  await session.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: startX, y: startY, button, buttons: mask, clickCount: 1, modifiers,
  })

  // move in steps for realism
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const mx = startX + (endX - startX) * t
    const my = startY + (endY - startY) * t
    await session.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: mx, y: my, button, buttons: mask, modifiers,
    })
  }

  // release
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: endX, y: endY, button, buttons: 0, clickCount: 1, modifiers,
  })
}

// ---------------------------------------------------------------------------
// Keyboard events
// ---------------------------------------------------------------------------

/**
 * Press and release a single key (for special keys: Enter, Tab, Escape, etc.).
 */
export async function cdpPressKey(
  session: CdpSession,
  key: string,
  options: KeyPressOptions = {},
): Promise<void> {
  const modifiers = toModifierMask(options.modifiers)
  const vk = keyToVirtualKeyCode(key)

  await session.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key,
    windowsVirtualKeyCode: vk,
    modifiers,
  })
  await session.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key,
    windowsVirtualKeyCode: vk,
    modifiers,
  })
}

/**
 * Insert text via CDP (single command, efficient for bulk text).
 */
export async function cdpInsertText(
  session: CdpSession,
  text: string,
): Promise<void> {
  await session.send("Input.insertText", { text })
}

/**
 * Type text character by character (for scenarios that need realistic typing speed).
 */
export async function cdpTypeChars(
  session: CdpSession,
  text: string,
): Promise<void> {
  for (const char of text) {
    await session.send("Input.dispatchKeyEvent", {
      type: "char",
      text: char,
      key: char,
    })
  }
}

// ---------------------------------------------------------------------------
// Virtual key code lookup (common subset)
// ---------------------------------------------------------------------------

function keyToVirtualKeyCode(key: string): number {
  const lower = key.toLowerCase()
  const map: Record<string, number> = {
    enter: 13,
    tab: 9,
    escape: 27,
    backspace: 8,
    delete: 46,
    arrowup: 38,
    arrowdown: 40,
    arrowleft: 37,
    arrowright: 39,
    home: 36,
    end: 35,
    pageup: 33,
    pagedown: 34,
    space: 32,
    f1: 112, f2: 113, f3: 114, f4: 115, f5: 116,
    f6: 117, f7: 118, f8: 119, f9: 120, f10: 121,
    f11: 122, f12: 123,
    shift: 16,
    control: 17,
    alt: 18,
    meta: 91,
  }
  if (lower in map) return map[lower]!
  // Printable characters use their char code
  if (key.length === 1) return key.toUpperCase().charCodeAt(0) || 0
  return 0
}
