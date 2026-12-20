import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const { version } = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const flags = process.argv.slice(2);
if (flags.length > 1 || flags.some((flag) => !["--beta", "--personal", "--local"].includes(flag))) {
  throw new Error("Choose one build mode: --beta, --personal, or --local.");
}
const [mode] = flags;
const beta = mode === "--beta";
const personal = mode === "--personal";
const cloud = mode !== "--local";
const server = cloud && !personal;
const usageKey = cloud ? "" : process.env.ANKILINGO_LOCAL_USAGE_KEY ?? "";
const deepSeekOrigin = "https://api.deepseek.com";
function parseServerOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && url.pathname === "/"
        && !url.search && !url.hash && !url.port && url.origin !== deepSeekOrigin) return url.origin;
  } catch {
    // URL parsing errors can include the supplied value. Keep it out of build logs.
  }
  throw new Error("The AnkiLingo API must have its own HTTPS origin on the default port.");
}
const cloudOrigin = personal ? deepSeekOrigin : server
  ? parseServerOrigin(process.env.ANKILINGO_API_ORIGIN ?? process.env.ANKILINGO_BETA_ORIGIN ?? "https://31.77.120.199")
  : undefined;
const manifest = {
  manifest_version: 3,
  name: "AnkiLingo",
  version,
  description: "Look up English words and explore simpler explanations of selected text.",
  action: { default_title: "Explain the selection" },
  permissions: ["activeTab", "scripting", "contextMenus", "storage"],
  host_permissions: ["https://api.dictionaryapi.dev/*", "http://127.0.0.1/*"],
};

const targets = cloud ? [{
  name: personal ? "chrome-personal" : beta ? "chrome-beta" : "chrome",
  js: "chrome120",
  background: { service_worker: "background.js" },
}] : [
  {
    name: "chrome-local",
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
    entryPoints: ["src/background.ts", "src/content.ts", ...(cloud ? ["src/options.ts"] : [])],
    outdir: fileURLToPath(output),
    bundle: true,
    format: "iife",
    target: js,
    minifySyntax: cloud,
    define: {
      __ANKILINGO_BETA__: String(beta),
      __ANKILINGO_PERSONAL__: String(personal),
      __ANKILINGO_CLOUD__: String(cloud),
      __ANKILINGO_CLOUD_ORIGIN__: JSON.stringify(cloudOrigin ?? ""),
      __ANKILINGO_USAGE_KEY__: JSON.stringify(usageKey),
      __ANKILINGO_USAGE_ENABLED__: String(Boolean(usageKey)),
      __ANKILINGO_USAGE_BROWSER__: JSON.stringify(name),
    },
    loader: { ".css": "text" },
    logLevel: "warning",
  });
  if (cloud) {
    await Promise.all(["options.html", "options.css", "icon.png"].map((file) =>
      copyFile(new URL(`beta/${file}`, root), new URL(file, output)),
    ));
    const policy = await readFile(new URL(personal ? "personal/privacy.html" : "beta/privacy.html", root), "utf8");
    await writeFile(new URL("privacy.html", output), beta || personal ? policy : policy
      .replaceAll("AnkiLingo BETA", "AnkiLingo")
      .replace("beta limits", "request limits")
      .replace("beta token", "AnkiLingo access token"));
  }
  await writeFile(
    new URL("manifest.json", output),
    JSON.stringify({
      ...manifest, background,
      ...(cloud ? {
        name: personal ? "AnkiLingo Personal" : beta ? "AnkiLingo BETA" : manifest.name,
        description: personal ? "Look up English words and get explanations directly from DeepSeek with your own API key."
          : beta ? "THIS EXTENSION IS FOR BETA TESTING. Look up English words and get plain-English explanations of selected text."
          : manifest.description,
        action: { ...manifest.action, default_icon: "icon.png" },
        host_permissions: ["https://api.dictionaryapi.dev/*", `${cloudOrigin}/*`],
        options_ui: { page: "options.html", open_in_tab: true },
        icons: { 128: "icon.png" },
      } : {}),
    }, null, 2) + "\n",
  );
  console.log(`Built dist/${name}`);
}));
