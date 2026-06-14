import { describe, expect, test } from "bun:test"

import {
  ChromeClientManager,
  ChromeControllerError,
  type ChromeTransportConnection,
} from "./index.js"

class FakeConnection implements ChromeTransportConnection {
  sent: string[] = []
  closed?: { code?: number; reason?: string }

  send(data: string): void {
    this.sent.push(data)
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason }
  }
}

async function lastRequest(connection: FakeConnection): Promise<{ id: string; method: string; args: unknown }> {
  await Promise.resolve()
  const raw = connection.sent.at(-1)
  if (!raw) throw new Error("expected a sent request")
  return JSON.parse(raw) as { id: string; method: string; args: unknown }
}

describe("ChromeClientManager", () => {
  test("attaches and lists clients", () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()

    const info = manager.attach(connection, {
      clientId: "chrome-a",
      metadata: { userId: "u1" },
    })

    expect(info.clientId).toBe("chrome-a")
    expect(info.userId).toBe("u1")
    expect(info.connected).toBe(true)
    expect(manager.listClients()).toHaveLength(1)
    expect(manager.getClient("chrome-a")?.connected).toBe(true)
  })

  test("updates metadata from hello without replacing server client id", () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "server-client" })

    manager.handleMessage(connection, JSON.stringify({
      type: "browser-control.hello",
      name: "extension",
      version: "1.2.3",
      clientId: "extension-client",
      capabilities: ["tabs"],
    }))

    expect(manager.getClient("server-client")).toMatchObject({
      clientId: "server-client",
      name: "extension",
      version: "1.2.3",
      reportedClientId: "extension-client",
      capabilities: ["tabs"],
    })
  })

  test("resolves controller requests from result messages", async () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })
    const controller = manager.getController("chrome-a")

    const resultPromise = controller.tabs({ action: "list" })
    const request = await lastRequest(connection)
    expect(request.method).toBe("tabs")

    manager.handleMessage(connection, JSON.stringify({
      type: "browser-control.result",
      id: request.id,
      result: { session: "default", tabs: [] },
    }))

    await expect(resultPromise).resolves.toEqual({ session: "default", tabs: [] })
  })

  test("rejects controller requests from error messages", async () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })
    const controller = manager.getController("chrome-a")

    const resultPromise = controller.tabs({ action: "list" })
    const request = await lastRequest(connection)

    manager.handleMessage(connection, JSON.stringify({
      type: "browser-control.error",
      id: request.id,
      error: {
        code: "CONTROLLER_ERROR",
        message: "boom",
        method: "tabs",
      },
    }))

    await expect(resultPromise).rejects.toMatchObject({
      code: "CONTROLLER_ERROR",
      message: "boom",
      method: "tabs",
    })
  })

  test("ignores non browser-control messages without closing the client", () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })

    manager.handleMessage(connection, "heartbeat")
    manager.handleMessage(connection, JSON.stringify({
      type: "app.event",
      payload: { topic: "ping" },
    }))
    manager.handleMessage(connection, JSON.stringify({
      type: "browser-control.message",
      topic: "app:event",
    }))

    expect(connection.closed).toBeUndefined()
    expect(manager.getClient("chrome-a")?.connected).toBe(true)
  })

  test("does not apply protocol payload limits to custom messages", () => {
    const manager = new ChromeClientManager({ maxPayloadBytes: 16 })
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })

    manager.handleMessage(connection, JSON.stringify({
      type: "app.event",
      payload: "this custom payload is larger than the protocol limit",
    }))

    expect(connection.closed).toBeUndefined()
    expect(manager.getClient("chrome-a")?.connected).toBe(true)
  })

  test("dispatches extension messages with the attached client context", async () => {
    const manager = new ChromeClientManager({
      onExtensionMessage: (message, context) => {
        expect(context.client.clientId).toBe("chrome-a")
        expect(typeof context.controller.snapshot).toBe("function")
        expect(message.action).toBe("run_task")
        context.reply({ ok: true, message: "accepted" })
      },
    })
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })

    manager.handleMessage(connection, JSON.stringify({
      type: "browser-control.message",
      id: "msg-1",
      action: "run_task",
      payload: {
        clientId: "spoofed-client",
      },
    }))
    await Promise.resolve()

    expect(connection.closed).toBeUndefined()
    expect(connection.sent).toContain(JSON.stringify({
      type: "browser-control.message",
      id: "msg-1",
      ok: true,
      message: "accepted",
    }))
  })

  test("closes the client for malformed browser-control messages", () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })

    manager.handleMessage(connection, JSON.stringify({
      type: "browser-control.result",
      result: { ok: true },
    }))

    expect(connection.closed?.code).toBe(1003)
    expect(manager.listClients()).toHaveLength(0)
  })

  test("times out pending controller requests", async () => {
    const manager = new ChromeClientManager({ requestTimeoutMs: 1 })
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })

    await expect(manager.getController("chrome-a").tabs({ action: "list" }))
      .rejects.toMatchObject({ code: "CHROME_EXTENSION_TIMEOUT" })
  })

  test("rejects pending requests when a client detaches", async () => {
    const manager = new ChromeClientManager()
    const connection = new FakeConnection()
    manager.attach(connection, { clientId: "chrome-a" })

    const resultPromise = manager.getController("chrome-a").tabs({ action: "list" })
    await lastRequest(connection)
    manager.detach(connection)

    await expect(resultPromise).rejects.toMatchObject({
      code: "CHROME_EXTENSION_DISCONNECTED",
    })
    expect(manager.listClients()).toHaveLength(0)
  })

  test("replaces duplicate client ids by default", () => {
    const manager = new ChromeClientManager()
    const first = new FakeConnection()
    const second = new FakeConnection()

    manager.attach(first, { clientId: "chrome-a" })
    manager.attach(second, { clientId: "chrome-a" })

    expect(first.closed?.code).toBe(1000)
    expect(manager.listClients()).toHaveLength(1)
    expect(manager.getClient("chrome-a")?.connected).toBe(true)
  })

  test("can reject duplicate client ids", () => {
    const manager = new ChromeClientManager({ duplicateClientPolicy: "reject" })
    const first = new FakeConnection()
    const second = new FakeConnection()

    manager.attach(first, { clientId: "chrome-a" })
    expect(() => manager.attach(second, { clientId: "chrome-a" })).toThrow(ChromeControllerError)

    expect(second.closed?.code).toBe(1013)
    expect(manager.listClients()).toHaveLength(1)
  })

  test("requires explicit client id when multiple clients are connected", () => {
    const manager = new ChromeClientManager()
    manager.attach(new FakeConnection(), { clientId: "chrome-a" })
    manager.attach(new FakeConnection(), { clientId: "chrome-b" })

    expect(() => manager.getDefaultController()).toThrow(ChromeControllerError)
    expect(() => manager.getDefaultController()).toThrow("存在多个 Chrome 客户端")
  })
})
