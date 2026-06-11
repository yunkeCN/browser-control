import { describe, expect, test } from "bun:test"

import type { NetworkRecord } from "./network.js"
import { recordToDetail, recordToListItem } from "./network.js"

describe("network mapping", () => {
  test("maps captured record to public list and detail shapes", () => {
    const record: NetworkRecord = {
      id: "7",
      url: "https://example.com/api",
      method: "POST",
      timestamp: 12.5,
      timestampMs: 1700000000000,
      timestampMissing: false,
      type: "fetch",
      source: "playwright",
      tabId: 3,
      status: "success",
      statusCode: 201,
      statusText: "Created",
      mimeType: "application/json",
      requestBody: "{\"name\":\"demo\"}",
      responseBdoy: "{\"ok\":true}",
      responseBdoyTypeHint: "text",
      requestHeaders: { accept: "application/json" },
      responseHeaders: { "content-type": "application/json" },
      responseBodyLength: 11,
      responseBodyError: null,
    }

    expect(recordToListItem(record)).toMatchObject({
      id: "7",
      url: "https://example.com/api",
      statusCode: 201,
      hasBody: true,
      bodyLength: 11,
    })
    expect(recordToDetail(record)).toMatchObject({
      id: "7",
      responseBdoy: "{\"ok\":true}",
      requestHeaders: { accept: "application/json" },
    })
  })
})
