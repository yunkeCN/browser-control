import { describe, expect, test } from "bun:test"

import { BrowserControllerError } from "../schemas/errors.js"
import { parseObsSeconds, parseTabId } from "./validation.js"

describe("validation helpers", () => {
  test("parses tab id from strings and numbers", () => {
    expect(parseTabId("12", "tabs", true)).toBe(12)
    expect(parseTabId(3, "tabs", true)).toBe(3)
    expect(() => parseTabId("x", "tabs", true)).toThrow(BrowserControllerError)
  })

  test("parses observation seconds with fallback and cap", () => {
    expect(parseObsSeconds(undefined)).toBe(0.5)
    expect(parseObsSeconds(2)).toBe(2)
    expect(parseObsSeconds(99)).toBe(10)
    expect(parseObsSeconds(-1)).toBe(0.5)
  })
})
