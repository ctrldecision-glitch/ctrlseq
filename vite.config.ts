import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"

export default defineConfig({
    plugins: [react()],
    base: "/",
    build: {
        rollupOptions: {
            input: {
                homepage: fileURLToPath(new URL("./index.html", import.meta.url)),
                intake: fileURLToPath(new URL("./intake.html", import.meta.url)),
            },
        },
    },
})
