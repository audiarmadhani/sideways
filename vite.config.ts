import { defineConfig } from "vite";

/** Players can only race each other when they run the same build: tracks and handling have to match exactly. */
export default defineConfig(({ command, mode }) => ({
  define: { __BUILD__: JSON.stringify(command === "build" && mode !== "test" ? Date.now().toString(36) : "dev") },
  // `npm run server` starts the race server there.
  server: { proxy: { "/api": { target: "http://localhost:8917", ws: true } } },
}));
