import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The web app: a static site that talks to Dropbox straight from the browser.
export default defineConfig({
  root: "web",
  base: "./",
  plugins: [react()],
  build: { outDir: "../dist-web", emptyOutDir: true },
  server: { port: 1430, strictPort: true },
  preview: { port: 4174, strictPort: true },
});
