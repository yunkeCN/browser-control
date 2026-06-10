import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import { build as viteBuild } from "vite"
import { zipSync, type Zippable } from "fflate"

const root = join(import.meta.dir, "..")
const extensionDir = join(root, "src", "chrome", "extension")
const uiDir = join(extensionDir, "ui")
const distDir = join(root, "dist", "chrome_extension")
const zipPath = join(root, "dist", "browser-control.zip")

// 1. Read version from outer package.json
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf-8"))
const version: string = pkg.version ?? "0.0.0"

await rm(distDir, { recursive: true, force: true })
await mkdir(distDir, { recursive: true })

// 2. Bundle service worker with Bun
const result = await Bun.build({
  entrypoints: [join(extensionDir, "index.ts")],
  outdir: distDir,
  target: "browser",
  format: "esm",
  minify: true,
  external: ["chrome"],
  naming: "[dir]/[name].[ext]",
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

console.log(`✓ service worker bundled ${result.outputs.length} file(s)`)

// 3. Build Svelte/Tailwind UI pages with Vite
await viteBuild({
  root: uiDir,
  base: "./",
  publicDir: false,
  plugins: [svelte(), tailwindcss()],
  build: {
    outDir: distDir,
    emptyOutDir: false,
    minify: true,
    target: "esnext",
    rollupOptions: {
      input: {
        sidebar: join(uiDir, "sidebar.html"),
        options: join(uiDir, "options.html"),
      },
    },
  },
})
console.log("✓ ui pages built with Vite")

// 4. Copy extension icons from the UI source directory
const iconFiles = ["icon16.png", "icon32.png", "icon48.png", "icon128.png"]
const distIconsDir = join(distDir, "icons")
await mkdir(distIconsDir, { recursive: true })
await Promise.all(iconFiles.map((file) => copyFile(join(uiDir, "icons", file), join(distIconsDir, file))))
console.log("✓ extension icons copied")

// 5. Copy manifest.json with version injected
const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf-8"))
manifest.version = version
await writeFile(join(distDir, "manifest.json"), JSON.stringify(manifest, null, 2))
console.log(`✓ manifest.json  version=${version}`)

// 6. Package built extension into zip archive
await packZip(distDir, zipPath)

console.log(`✓ extension archived → ${zipPath}`)
console.log(`\nDone → ${distDir}`)

type FileEntry = {
  name: string
  data: Uint8Array
}

async function collectFiles(root: string, relative = ""): Promise<FileEntry[]> {
  const entries = await readdir(root, { withFileTypes: true })
  const files: FileEntry[] = []

  for (const entry of entries) {
    const abs = join(root, entry.name)
    const name = relative ? `${relative}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(abs, name)))
      continue
    }
    if (!entry.isFile()) continue
    const data = new Uint8Array(await readFile(abs))
    files.push({ name, data })
  }

  return files
}

async function packZip(sourceDir: string, outFile: string): Promise<void> {
  const files = await collectFiles(sourceDir)
  const zip: Zippable = {}
  for (const file of files) {
    zip[file.name] = file.data
  }

  const archive = zipSync(zip)
  await writeFile(outFile, archive)
}
