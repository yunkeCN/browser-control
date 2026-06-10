import path from "node:path"

export type ReactIntegrationServer = {
  origin: string
  stop: () => void
}

export async function startReactIntegrationServer(): Promise<ReactIntegrationServer> {
  const bundle = await buildClientBundle()
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const url = new URL(request.url)

      if (url.pathname === "/assets/app.js") {
        return new Response(bundle, {
          headers: { "Content-Type": "text/javascript; charset=utf-8" },
        })
      }

      if (url.pathname === "/api/save") {
        return Response.json({ ok: true, received: true })
      }

      if (url.pathname === "/api/fail") {
        return Response.json({ ok: false, reason: "forced failure" }, { status: 500 })
      }

      if (url.pathname === "/download") {
        return new Response("integration download payload\n", {
          headers: {
            "Content-Type": "text/plain",
            "Content-Disposition": "attachment; filename=integration-download.txt",
          },
        })
      }

      return new Response(html(url.pathname), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })
    },
  })

  return {
    origin: `http://${server.hostname}:${server.port}`,
    stop: () => server.stop(true),
  }
}

async function buildClientBundle(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [path.join(import.meta.dir, "client.tsx")],
    target: "browser",
    format: "esm",
    minify: false,
  })

  if (!result.success) {
    const messages = result.logs.map((log) => log.message).join("\n")
    throw new Error(`React integration client build failed:\n${messages}`)
  }

  return await result.outputs[0]!.text()
}

function html(pathname: string): string {
  return `<!doctype html>
<html>
  <head>
    <title>Browser Control Lab - ${pathname}</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 24px; }
      main { display: grid; gap: 28px; max-width: 840px; }
      section { display: grid; gap: 12px; }
      label { display: grid; gap: 4px; }
      #drop-target { border: 2px dashed #777; padding: 24px; min-height: 64px; }
      #drag-source { display: inline-block; padding: 12px 16px; border: 1px solid #333; width: 120px; user-select: none; }
      #free-drag-source { display: inline-block; padding: 12px 16px; border: 1px solid #333; width: 140px; user-select: none; }
      #free-drag-target { border: 2px dashed #777; padding: 24px; min-height: 64px; }
    </style>
  </head>
  <body data-route="${pathname}">
    <div id="root"></div>
    <script type="module" src="/assets/app.js"></script>
  </body>
</html>`
}
