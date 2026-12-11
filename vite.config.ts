import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "./",
  // The desktop app waits for and loads exactly this address, so don't let
  // Vite drift to another port or address when 5173 is busy.
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
});
