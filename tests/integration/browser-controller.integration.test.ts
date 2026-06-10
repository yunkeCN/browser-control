import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chromium, type BrowserContext } from "playwright"

import type { SnapshotNode } from "../../src/schemas/actions/common"
import { BrowserControllerError, type BrowserControllerErrorCode } from "../../src/schemas/errors"
import { createPlaywrightBrowserController, type PlaywrightBrowserController } from "../../src/playwright"
import { startReactIntegrationServer } from "./react-fixture/server"

const maybeDescribe = process.env.BROWSER_CONTROL_REAL_TEST === "1" ? describe.serial : describe.skip

maybeDescribe("BrowserController integration coverage", () => {
  let controller: PlaywrightBrowserController
  let context: BrowserContext
  let origin = ""
  let tempDir = ""
  let stopServer: (() => void) | undefined

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), "browser-control-integration-"))
    const server = await startReactIntegrationServer()
    origin = server.origin
    stopServer = server.stop

    const profileDir = path.join(tempDir, "profiles")
    await mkdir(profileDir, { recursive: true })
    context = await chromium.launchPersistentContext(profileDir, {
      headless: true,
      downloadsPath: path.join(tempDir, "downloads"),
    })
    context.setDefaultTimeout(10000)
    context.setDefaultNavigationTimeout(10000)
    controller = createPlaywrightBrowserController(context)

    expect(await controller.create_session({ name: "integration" })).toEqual({ created: true })
  }, 60000)

  afterAll(async () => {
    await controller?.dispose()
    await context?.close()
    stopServer?.()
    if (tempDir) await rm(tempDir, { recursive: true, force: true })
  })

  test("covers session, navigation, tabs, snapshot and text methods", async () => {
    expect(await controller.create_session({ name: "integration" })).toEqual({ created: false })

    const first = await controller.navigate({ url: `${origin}/history-start` })
    expect(first.navigationComplete).toBe(true)
    expect(first.session).toBe("integration")
    expect(first.title).toContain("history-start")

    const initialText = await controller.get_text({})
    expect(initialText.text).toContain("Browser Control Lab")
    expect(initialText.url).toContain("/history-start")

    const elementText = await controller.get_text({ element: "#targeted-text" })
    expect(elementText.text).toBe("Targeted element text")

    const filteredSnapshot = await controller.snapshot({
      roles: ["button", "textbox"],
      textIncludes: "Save",
      boxes: true,
    })
    expect(filteredSnapshot.snapshotId).toMatch(/^snapshot-/)
    const saveButton = findNode(filteredSnapshot.tree, (node) => node.role === "button" && node.name === "Save")
    expect(saveButton?.ref).toBeTruthy()

    const targetText = await controller.get_text({ target: saveButton!.ref })
    expect(targetText.text).toBe("Save")

    const tagSnapshot = await controller.snapshot({
      tags: ["input"],
      textIncludes: "Quick entry",
      visibleTextOnly: true,
    })
    expect(findNode(tagSnapshot.tree, (node) => node.tag === "input" && node.name === "Quick entry")).toBeTruthy()

    const viewportSnapshot = await controller.snapshot({ roles: ["button"], viewportOnly: true, boxes: true })
    expect(findNode(viewportSnapshot.tree, (node) => node.name === "Save")).toBeTruthy()
    expect(findNode(viewportSnapshot.tree, (node) => node.name === "Bottom marker")).toBeUndefined()

    await controller.navigate({ url: `${origin}/history-next` })
    const back = await controller.navigate_back({ tabId: String(first.tabId) })
    expect(back.url).toContain("/history-start")

    const second = await controller.navigate({ url: `${origin}/secondary`, newTab: true })
    expect(second.tabId).not.toBe(first.tabId)

    const secondSnapshot = await controller.snapshot({
      tabId: second.tabId,
      roles: ["heading"],
      textIncludes: "Browser Control Lab",
    })
    expect(secondSnapshot.texts).toBeGreaterThanOrEqual(1)

    const listed = await controller.tabs({ action: "list" })
    expect("tabs" in listed && listed.tabs.length).toBeGreaterThanOrEqual(2)

    const matched = await controller.tabs({ action: "list", match: "secondary" })
    expect("tabs" in matched && matched.tabs).toHaveLength(1)

    const selectedByMatch = await controller.tabs({ action: "select", match: "secondary" })
    expect("tab" in selectedByMatch && selectedByMatch.tab.id).toBe(second.tabId)

    const selected = await controller.tabs({ action: "select", tabId: String(first.tabId) })
    expect("tab" in selected && selected.tab.id).toBe(first.tabId)

    const closed = await controller.tabs({ action: "close", match: "secondary" })
    expect("closed" in closed && closed.closed).toBe(1)
  }, 60000)

  test("covers complex form filling, upload, typing, pressing and evaluate", async () => {
    await controller.navigate({ url: origin })

    const formResult = await controller.fill_form({
      fields: [
        { name: "Name", type: "textbox", value: "Alice", inputElement: "#name" },
        { name: "Bio", type: "textbox", value: "Runs integration tests", inputElement: "#bio" },
        { name: "Agree", type: "checkbox", value: "true", inputElement: "#agree" },
        { name: "Express", type: "radio", value: "true", inputElement: "#shipping-express" },
        { name: "Plan", type: "combobox", value: "Advanced", inputElement: "#plan" },
        { name: "Volume", type: "slider", value: "75", inputElement: "#volume" },
      ],
    })
    expect(formResult.failed).toEqual([])
    expect(formResult.filled.map((item) => item.name)).toEqual(["Name", "Bio", "Agree", "Express", "Plan", "Volume"])

    const fallbackFormResult = await controller.fill_form({
      fields: [
        { name: "Name", type: "textbox", value: "Bob" },
        { name: "Bio", type: "textbox", value: "Label based fill" },
        { name: "Agree to terms", type: "checkbox", value: "false" },
        { name: "Standard", type: "radio", value: "true" },
        { name: "Plan", type: "combobox", value: "Enterprise" },
        { name: "Volume", type: "slider", value: "33" },
        { name: "Missing field", type: "textbox", value: "ignored" },
      ],
    })
    expect(fallbackFormResult.filled.map((item) => item.name)).toEqual([
      "Name",
      "Bio",
      "Agree to terms",
      "Standard",
      "Plan",
      "Volume",
    ])
    expect(fallbackFormResult.failed).toHaveLength(1)
    expect(fallbackFormResult.failed[0]?.name).toBe("Missing field")

    const uploadPath = path.join(tempDir, "avatar.txt")
    await writeFile(uploadPath, "avatar payload")
    expect(await controller.upload_file({ inputElement: "#avatar", paths: [uploadPath] })).toEqual({ filled: true })
    const secondUploadPath = path.join(tempDir, "avatar-target.txt")
    await writeFile(secondUploadPath, "avatar target payload")
    expect(await controller.upload_file({ inputTarget: "#avatar", paths: [secondUploadPath] })).toEqual({ filled: true })

    const typed = await controller.type({ element: "#quick-entry", text: "Launch", slowly: true })
    expect(typed.typed).toBe(true)
    const pressed = await controller.press({ element: "#quick-entry", key: "Enter" })
    expect(pressed.pressed).toBe(true)
    await expectFormState(controller, { quickSubmit: "Launch" })

    const modifiedPress = await controller.press({ element: "#quick-entry", key: "Enter", modifiers: ["Alt"] })
    expect(modifiedPress.pressed).toBe(true)
    await expectFormState(controller, { quickSubmit: "alt-enter" })

    const submittedType = await controller.type({ element: "#quick-entry", text: "SubmitNow", submit: true })
    expect(submittedType.typed).toBe(true)
    await expectFormState(controller, { quickSubmit: "SubmitNow" })

    const activePress = await controller.press({ key: "Enter" })
    expect(activePress.pressed).toBe(true)

    const evaluated = await controller.evaluate({
      function: "() => JSON.parse(document.querySelector('#form-state').value)",
    })
    expect(JSON.parse(evaluated.result)).toEqual({
      name: "Bob",
      bio: "Label based fill",
      agree: false,
      shipping: "standard",
      plan: "Enterprise",
      volume: "33",
      uploadStatus: "1",
      quickSubmit: "SubmitNow",
      dropStatus: "empty",
      freeDragStatus: "empty",
    })

    const elementEval = await controller.evaluate({
      element: "#quick-entry",
      function: "(element) => element.value",
    })
    expect(JSON.parse(elementEval.result)).toBe("SubmitNow")

    const consoleEval = await controller.evaluate({
      function: "() => { console.log('integration console branch'); return 42 }",
    })
    expect(JSON.parse(consoleEval.result)).toBe(42)
    expect(consoleEval.consoleMessages).toContain("[log] integration console branch")
  }, 60000)

  test("covers pointer interactions: click, text/xy click, hover, scroll and drag", async () => {
    await controller.navigate({ url: origin })

    const snapshot = await controller.snapshot({ roles: ["button", "textbox"], boxes: true })
    const saveButton = findNode(snapshot.tree, (node) => node.role === "button" && node.name === "Save")
    expect(saveButton?.ref).toBeTruthy()

    const clicked = await controller.click({
      target: saveButton!.ref,
      obsSeconds: 1,
      interceptRequests: { filter: "/api/save", maxRequests: 1 },
    })
    expect(clicked.clicked).toBe(true)
    expect(clicked.Observation.networks?.[0]?.url).toContain("/api/save")

    const secondNetworkClick = await controller.click({
      element: "#save",
      obsSeconds: 1,
      interceptRequests: { filter: "/api/save", startIndex: 1, maxRequests: 1 },
    })
    expect(secondNetworkClick.Observation.networks).toHaveLength(1)
    expect(secondNetworkClick.Observation.networks?.[0]?.url).toContain("phase=second")

    const doubleClick = await controller.click({ element: "#double-click", clickCount: 2 })
    expect(doubleClick.clicked).toBe(true)
    await expectPageState(controller, { doubleClickStatus: "double-clicked" })

    const shiftClick = await controller.click({ element: "#modified-click", modifiers: ["Shift"], force: true })
    expect(shiftClick.clicked).toBe(true)
    await expectPageState(controller, { modifiedClickStatus: "shift-click" })

    const rightClick = await controller.click({ element: "#modified-click", button: "right" })
    expect(rightClick.clicked).toBe(true)
    await expectPageState(controller, { modifiedClickStatus: "right-click" })

    await controller.evaluate({
      element: "#coordinate-button",
      function: "(element) => element.scrollIntoView({ block: 'center' })",
    })
    const coordinateRect = await controller.evaluate({
      element: "#coordinate-button",
      function: "(element) => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; }",
    })
    const box = JSON.parse(coordinateRect.result) as { x: number; y: number; width: number; height: number }
    const pointX = box.x + box.width / 2
    const pointY = box.y + box.height / 2
    const hitTarget = await controller.evaluate({
      function: `() => document.elementFromPoint(${pointX}, ${pointY})?.id`,
    })
    expect(JSON.parse(hitTarget.result)).toBe("coordinate-button")
    const xyClick = await controller.click_text_by_xy({ x: pointX, y: pointY, text: "Coordinate action" })
    expect(xyClick.clicked).toBe(true)
    await expectPageState(controller, { coordinateStatus: "coordinate-clicked" })

    // --- click_text_by_xy with text + roles: locate #panel-button at its center, verify text, click
    const panelRect = await controller.evaluate({
      element: "#panel-button",
      function: "(element) => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; }",
    })
    const panelBox = JSON.parse(panelRect.result) as { x: number; y: number; width: number; height: number }
    const panelPointX = panelBox.x + panelBox.width / 2
    const panelPointY = panelBox.y + panelBox.height / 2
    const panelClick = await controller.click_text_by_xy({ text: "Open panel", roles: ["button"], x: panelPointX, y: panelPointY })
    expect(panelClick.clicked).toBe(true)
    await expectPageState(controller, { panelText: "Panel is open" })

    const hover = await controller.hover({ element: "#hover-card" })
    expect(hover.hovered).toBe(true)
    await expectPageState(controller, { hoverStatus: "hovered" })

    const scrolled = await controller.scroll({ deltaY: 700, mousePosition: { pointX: 20, pointY: 20 } })
    expect(scrolled.scrolled).toBe(true)
    expect(scrolled.scrollY).toBeGreaterThan(0)

    await controller.evaluate({ function: "() => window.scrollTo(0, 0)" })
    const targetScroll = await controller.scroll({ deltaY: 120, mousePosition: { in_target: "#save" } })
    expect(targetScroll.scrolled).toBe(true)

    const dragged = await controller.drag({ startTarget: "#drag-source", endTarget: "#drop-target" })
    expect(dragged.dragged).toBe(true)
    await expectPageState(controller, { dropStatus: "card-1" })

    await controller.evaluate({
      element: "#free-drag-source",
      function: "(element) => element.scrollIntoView({ block: 'center' })",
    })
    const freeDragStart = await getElementCenter(controller, "#free-drag-source")
    const freeDragEnd = await getElementCenter(controller, "#free-drag-target")
    const coordinateDrag = await controller.drag({
      startX: freeDragStart.x,
      startY: freeDragStart.y,
      endX: freeDragEnd.x,
      endY: freeDragEnd.y,
    })
    expect(coordinateDrag.dragged).toBe(true)
    await expectPageState(controller, { freeDragStatus: "coordinate-dropped" })

    await controller.evaluate({ function: "() => window.scrollTo(0, 0)" })
    const bottomClick = await controller.click({ element: "#bottom-button", scrollToViewFirst: true })
    expect(bottomClick.clicked).toBe(true)
    await expectPageState(controller, { bottomStatus: "bottom-clicked" })
  }, 60000)

  test("covers network detail, download and dialog handling", async () => {
    const page = await controller.navigate({ url: origin })

    await controller.click({ element: "#save", obsSeconds: 1 })
    const network = await controller.network_list({
      method: "POST",
      statusCode: 200,
      urlFilter: "/api/save",
      responseSearch: "received",
      limit: 10,
      lastSeconds: 30,
    })
    expect(network.matched).toBeGreaterThanOrEqual(1)
    const detail = await controller.network_detail({ requestId: network.requests[0]!.id })
    expect(detail.method).toBe("POST")
    expect(detail.responseBdoy).toContain("\"received\":true")

    const tabNetwork = await controller.network_list({ tabId: page.tabId, urlFilter: "/api/save", limit: 5 })
    expect(tabNetwork.requests.length).toBeGreaterThanOrEqual(1)
    expect(tabNetwork.requests.every((request) => request.tabId === page.tabId)).toBe(true)

    const failedFetch = await controller.evaluate({
      function: "() => fetch('/api/fail').then((response) => response.status)",
    })
    expect(JSON.parse(failedFetch.result)).toBe(500)
    const failedNetwork = await controller.network_list({ statusCode: 500, urlFilter: "/api/fail", limit: 1 })
    expect(failedNetwork.matched).toBeGreaterThanOrEqual(1)
    expect(failedNetwork.requests[0]?.status).toBe("error")

    const downloaded = await controller.download({
      url: `${origin}/download`,
      filename: "integration-download.txt",
    })
    expect(downloaded.state).toBe("complete")
    expect(downloaded.fileName).toBe("integration-download.txt")
    expect(downloaded.path).toBeTruthy()
    expect((await stat(downloaded.path!)).size).toBeGreaterThan(0)

    await controller.evaluate({
      function: "() => { setTimeout(() => { const value = window.prompt('Approval code?', ''); document.body.dataset.dialogValue = value || ''; }, 900); return 'scheduled'; }",
    })
    await delay(1200)
    const dialogResult = await controller.handle_dialog({ accept: true, promptText: "APPROVED" })
    expect(dialogResult.networks ?? []).toEqual([])
    await delay(100)

    const dialogState = await controller.evaluate({
      function: "() => document.body.dataset.dialogValue",
    })
    expect(JSON.parse(dialogState.result)).toBe("APPROVED")

    await controller.evaluate({
      function: "() => { setTimeout(() => { document.body.dataset.confirmValue = window.confirm('Continue?') ? 'accepted' : 'dismissed'; }, 900); return 'scheduled'; }",
    })
    await delay(1200)
    const dismissedDialog = await controller.handle_dialog({ accept: false })
    expect(dismissedDialog.networks ?? []).toEqual([])
    await delay(100)

    const dismissedState = await controller.evaluate({
      function: "() => document.body.dataset.confirmValue",
    })
    expect(JSON.parse(dismissedState.result)).toBe("dismissed")
  }, 20000)

  test("covers representative controller error branches", async () => {
    await controller.navigate({ url: origin })

    await expectControllerError(controller.click({ element: "#missing" }), {
      code: "TARGET_NOT_FOUND",
      method: "click",
      field: "element",
    })
    await expectControllerError(controller.network_detail({ requestId: "missing-request" }), {
      code: "NETWORK_NOT_FOUND",
      method: "network_detail",
      field: "requestId",
    })
    await expectControllerError(controller.handle_dialog({ accept: true }), {
      code: "DIALOG_NOT_FOUND",
      method: "handle_dialog",
    })
    await expectControllerError(controller.upload_file({ inputElement: "#avatar", paths: [] }), {
      code: "INVALID_ARGUMENT",
      method: "upload_file",
      field: "paths",
    })
    await expectControllerError(controller.tabs({ action: "select", match: "not-open" }), {
      code: "TAB_NOT_FOUND",
      method: "tabs",
      field: "match",
    })
  }, 20000)

  test("covers close_session", async () => {
    const sessionClosed = await controller.close_session({ name: "integration" })
    expect(sessionClosed.closed).toBe("integration")
    expect(sessionClosed.tabCount).toBeGreaterThanOrEqual(1)
  }, 20000)
})

function findNode(tree: SnapshotNode[], predicate: (node: SnapshotNode) => boolean): SnapshotNode | undefined {
  for (const node of tree) {
    if (predicate(node)) return node
    const child = node.children ? findNode(node.children, predicate) : undefined
    if (child) return child
  }
  return undefined
}

async function expectPageState(controller: PlaywrightBrowserController, expected: Record<string, string>): Promise<void> {
  const result = await controller.evaluate({
    function: "() => ({ panelText: document.querySelector('#panel')?.textContent ?? '', coordinateStatus: document.querySelector('#coordinate-status')?.textContent ?? '', hoverStatus: document.querySelector('#hover-status')?.textContent ?? '', doubleClickStatus: document.querySelector('#double-click-status')?.textContent ?? '', modifiedClickStatus: document.querySelector('#modified-click-status')?.textContent ?? '', dropStatus: document.querySelector('#drop-status')?.textContent ?? '', freeDragStatus: document.querySelector('#free-drag-status')?.textContent ?? '', bottomStatus: document.querySelector('#bottom-status')?.textContent ?? '' })",
  })
  expect(JSON.parse(result.result)).toMatchObject(expected)
}

async function expectFormState(controller: PlaywrightBrowserController, expected: Record<string, string>): Promise<void> {
  const result = await controller.evaluate({
    function: "() => JSON.parse(document.querySelector('#form-state').value)",
  })
  expect(JSON.parse(result.result)).toMatchObject(expected)
}

async function getElementCenter(controller: PlaywrightBrowserController, element: string): Promise<{ x: number; y: number }> {
  const result = await controller.evaluate({
    element,
    function: "(element) => { const box = element.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; }",
  })
  return JSON.parse(result.result) as { x: number; y: number }
}

async function expectControllerError(
  promise: Promise<unknown>,
  expected: { code: BrowserControllerErrorCode; method: string; field?: string },
): Promise<void> {
  try {
    await promise
    throw new Error("Expected BrowserControllerError")
  } catch (error) {
    expect(error).toBeInstanceOf(BrowserControllerError)
    const controllerError = error as BrowserControllerError
    expect(controllerError.code).toBe(expected.code)
    expect(controllerError.method).toBe(expected.method)
    if (expected.field) expect(controllerError.field).toBe(expected.field)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
