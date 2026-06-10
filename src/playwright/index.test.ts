import { describe, expect, test } from "bun:test"
import { chromium } from "playwright"

import { BrowserControllerError, PlaywrightBrowserController, createPlaywrightBrowserController } from "./index"

describe("playwright public exports", () => {
  test("exports controller factory and error type", async () => {
    const browser = await chromium.launch()
    const context = await browser.newContext()
    const controller = createPlaywrightBrowserController(context)

    expect(controller).toBeInstanceOf(PlaywrightBrowserController)
    expect(new BrowserControllerError("x", { code: "INVALID_ARGUMENT", method: "test" }).code).toBe("INVALID_ARGUMENT")
    await controller.dispose()
    await browser.close()
  })
})
