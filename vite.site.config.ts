import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    outDir: ".static/site",
    emptyOutDir: true,
    rollupOptions: {
      input: "site/index.html",
    },
  },
  server: {
    host: "0.0.0.0",
  },
})
