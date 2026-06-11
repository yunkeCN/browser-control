import { describe, expect, test } from "bun:test"

import {
  filterSnapshotTree,
  normalizeRef,
  normalizeRefForOutput,
  parseAriaSnapshot,
} from "./snapshot.js"

describe("snapshot helpers", () => {
  test("parses Playwright AI aria snapshot refs, states and boxes", () => {
    const tree = parseAriaSnapshot(`
- heading "Todo App" [level=1]
- textbox "What needs to be done?" [ref=e5] [box=10,20,300,40]
- listitem:
  - checkbox "Toggle Todo" [ref=f1e10] [checked=true]
  - text: "Buy groceries"
`)

    expect(tree[0]?.role).toBe("heading")
    expect(tree[0]?.state?.level).toBe(1)
    expect(tree[1]?.ref).toBe("@e5")
    expect(tree[1]?.box).toEqual({ x: 10, y: 20, width: 300, height: 40 })
    expect(tree[2]?.children?.[0]?.ref).toBe("@f1e10")
    expect(tree[2]?.children?.[0]?.state?.checked).toBe(true)
    expect(tree[2]?.children?.[1]?.text).toBe("Buy groceries")
  })

  test("normalizes input refs and output refs", () => {
    expect(normalizeRef("@e12")).toBe("e12")
    expect(normalizeRef("f2e99")).toBe("f2e99")
    expect(normalizeRefForOutput("e12")).toBe("@e12")
  })

  test("filters tree while preserving matched descendants and parents", () => {
    const tree = parseAriaSnapshot(`
- list:
  - button "Save" [ref=e1]
  - link "Cancel" [ref=e2]
`)
    const result = filterSnapshotTree(tree, { roles: ["button"], boxes: false })

    expect(result.filtered).toBe(1)
    expect(result.tree).toHaveLength(1)
    expect(result.tree[0]?.children).toHaveLength(1)
    expect(result.tree[0]?.children?.[0]?.name).toBe("Save")
  })

  test("filters viewport nodes by both top-left and bottom-right bounds", () => {
    const tree = parseAriaSnapshot(`
- button "Visible" [ref=e1] [box=10,20,100,40]
- button "Below viewport" [ref=e2] [box=10,900,100,40]
- button "Right of viewport" [ref=e3] [box=900,20,100,40]
`)
    const result = filterSnapshotTree(tree, {
      roles: ["button"],
      viewportOnly: true,
      viewport: { width: 800, height: 600 },
    })

    expect(result.tree.map((node) => node.name)).toEqual(["Visible"])
  })
})
