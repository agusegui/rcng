import { defineConfig } from 'vite'
import wasm from 'vite-plugin-wasm'

export default defineConfig({
    plugins: [wasm()],
    // Rapier ships its physics as a .wasm ES module; keep it out of dep pre-bundling.
    optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
    build: { target: 'esnext' },
    server: { host: true },
})
