import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const outdir = join(root, "dist")
const builds = [
  { entrypoint: join(root, "index.ts"), outdir },
  { entrypoint: join(root, "src", "schemas", "index.ts"), outdir: join(outdir, "src", "schemas") },
]

await mkdir(outdir, { recursive: true })

let outputCount = 0

for (const build of builds) {
  const result = await Bun.build({
    entrypoints: [build.entrypoint],
    outdir: build.outdir,
    target: "node",
    format: "esm",
    packages: "external",
    naming: "[name].js",
  })

  if (!result.success) {
    for (const log of result.logs) console.error(log)
    process.exit(1)
  }

  outputCount += result.outputs.length
}

await mkdir(join(outdir, "src", "playwright"), { recursive: true })
await writeFile(
  join(outdir, "src", "playwright", "index.js"),
  `export {
  BrowserControllerError,
  PlaywrightBrowserController,
  createPlaywrightBrowserController,
} from "../../index.js"
`,
)

await mkdir(join(outdir, "src", "chrome"), { recursive: true })
await writeFile(
  join(outdir, "src", "chrome", "index.js"),
  `export {
  ChromeBrowserController,
  ChromeControllerError,
  chromeControllerError,
} from "../../index.js"
`,
)
outputCount += 2

console.log(`✓ library bundled ${outputCount} file(s)`)
