import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { ports } from "./shared/config.ts";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve, dirname, extname, sep } from "node:path";
const nodeRequire = createRequire(import.meta.url);
export default defineConfig(() => {
  // The launcher loads .env once and injects resolved ports into both services.
  // Reading Vite-only mode files here would let the proxy diverge from the API.
  const { apiPort, webPort } = ports(process.env);
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": resolve("src") } },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            renderer: ["react", "react-dom", "react-dom/client"],
          },
        },
      },
    },
    // Explicit config prevents esbuild searching restricted ancestor directories on Windows.
    optimizeDeps: {
      esbuildOptions: {
        tsconfigRaw: {
          compilerOptions: { target: "ES2022", jsx: "react-jsx" },
        },
        plugins: [
          {
            name: "workspace-dependency-reader",
            setup(build) {
              // Use Node's resolver/reader for dependencies; Go's ancestor directory
              // enumeration fails in restricted Windows workspaces even for allowed files.
              build.onResolve({ filter: /.*/ }, (args) => {
                try {
                  const path = nodeRequire.resolve(
                    args.path.startsWith(".")
                      ? resolve(args.resolveDir, args.path)
                      : args.path,
                    { paths: [args.resolveDir || process.cwd()] },
                  );
                  if (!path.startsWith(resolve("node_modules") + sep)) return;
                  // Vite's scanner owns CSS/assets. Treating font CSS as JavaScript
                  // breaks cold discovery even when an existing cache can render.
                  if (!/\.(?:[cm]?js|json)$/.test(path)) return;
                  return { path, namespace: "fincheck-dependency" };
                } catch {
                  return;
                }
              });
              build.onLoad(
                { filter: /.*/, namespace: "fincheck-dependency" },
                (args) => ({
                  contents: readFileSync(args.path, "utf8"),
                  resolveDir: dirname(args.path),
                  loader: extname(args.path) === ".json" ? "json" : "js",
                }),
              );
            },
          },
        ],
      },
    },
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
      proxy: {
        "/api": {
          target: `http://127.0.0.1:${apiPort}`,
          configure(proxy) {
            proxy.on("error", (_error, _request, response) => {
              if ("writeHead" in response && !response.headersSent) {
                response.writeHead(502, {
                  "Content-Type": "application/json; charset=utf-8",
                  "Cache-Control": "no-store",
                });
                response.end(
                  JSON.stringify({
                    success: false,
                    error: {
                      code: "BACKEND_UNAVAILABLE",
                      message:
                        "FinCheck API is unavailable. Check the backend startup logs.",
                    },
                  }),
                );
              }
            });
          },
        },
      },
    },
  };
});
