// Production build of the server: ESM files dist/main.js, dist/llm-costs.js (the cost script) and dist/llm-trial.js (the trial runner), with the
// workspace packages (engine, content, bots) bundled in and every npm
// dependency left external (they come from node_modules; PGlite loads its
// WASM files from its own package). Used for the Lightsail
// release build (docs/deploy.md).
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const external = Object.entries(pkg.dependencies)
  .filter(([, version]) => !String(version).startsWith("workspace:"))
  .flatMap(([name]) => [name, `${name}/*`]);

await build({
  entryPoints: ["main", "llm-costs", "llm-trial"].map((name) => new URL(`./src/${name}.ts`, import.meta.url).pathname),
  outdir: new URL("./dist/", import.meta.url).pathname,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  // `pg` requires this only if it's installed (it isn't).
  external: [...external, "pg-native"],
  logLevel: "info",
});
