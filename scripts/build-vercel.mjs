import { build } from "esbuild";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";

// Vercel Build Output API: keep the pg worker next to the function entrypoint.
const output = ".vercel/output";
const fn = `${output}/functions/api.func`;
await rm(output, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await cp("supabase/prod-ca-2021.crt", `${fn}/prod-ca-2021.crt`);
await cp("dist", `${output}/static`, { recursive: true });
await build({
  entryPoints: ["server/vercel.ts", "server/postgres-thread.mjs"],
  outdir: fn,
  outExtension: { ".js": ".mjs" },
  platform: "node",
  target: "node22",
  format: "esm",
  bundle: true,
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
await writeFile(
  `${fn}/.vc-config.json`,
  JSON.stringify({
    runtime: "nodejs22.x",
    handler: "vercel.mjs",
    launcherType: "Nodejs",
    maxDuration: 60,
  }),
);
await writeFile(
  `${output}/config.json`,
  JSON.stringify({
    version: 3,
    routes: [
      { src: "^/api(?:/.*)?$", dest: "/api" },
      { handle: "filesystem" },
      { src: "/.*", dest: "/index.html" },
    ],
  }),
);
