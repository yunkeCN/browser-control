import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

const defaultSiteAssetBase = "https://res.myscrm.cn/cdnjs/versions/ai-lab/browser-control/latest/"

export default defineConfig(({ command }) => ({
  root: "site",
  base: command === "build"
    ? withTrailingSlash(process.env.SITE_ASSET_BASE ?? defaultSiteAssetBase)
    : "./",
  plugins: [tailwindcss()],
  build: {
    outDir: "../.static",
    emptyOutDir: false,
    assetsDir: "assets",
    rollupOptions: {
      input: "index.html",
      output: {
        entryFileNames: "assets/site-[name]-[hash].js",
        chunkFileNames: "assets/site-[name]-[hash].js",
        assetFileNames: "assets/site-[name]-[hash][extname]",
      },
    },
  },
  server: {
    host: "0.0.0.0",
  },
}))

function withTrailingSlash(value: string): string {
  const trimmed = value.trim()
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`
}
