import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const { version } = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const manifest = {
  manifest_version: 3,
  name: "AnkiLingo",
  version,
  description: "Look up English words and explore simpler explanations of selected text.",
  action: { default_title: "Explain the selection" },
  permissions: ["activeTab", "scripting", "contextMenus", "storage"],
  host_permissions: ["https://api.dictionaryapi.dev/*", "http://127.0.0.1/*"],
};

const targets = [
  {
    name: "chrome",
    js: "chrome120",
    background: { service_worker: "background.js" },
  },
  {
    name: "safari",
    js: "safari16.4",
    background: { scripts: ["background.js"], persistent: false },
  },
];

await Promise.all(targets.map(async ({ name, js, background }) => {
  const output = new URL(`dist/${name}/`, root);
  await mkdir(output, { recursive: true });
  await build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: ["src/background.ts", "src/content.ts"],
    outdir: fileURLToPath(output),
    bundle: true,
    format: "iife",
    target: js,
    loader: { ".css": "text" },
    logLevel: "warning",
  });
  await writeFile(
    new URL("manifest.json", output),
    JSON.stringify({ ...manifest, background }, null, 2) + "\n",
  );
  console.log(`Built dist/${name}`);
}));
