import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/guide.html": ["guide.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/hwangdo-coast.webp": ["hwangdo-coast.webp", "image/webp"],
};
const assets = Object.fromEntries(Object.entries(files).map(([url, [file, type]]) => [
  url, { type, content: readFileSync(`public/${file}`, "base64") },
]));
mkdirSync("dist/server", { recursive: true });
writeFileSync("dist/server/index.js", `const assets = ${JSON.stringify(assets)};\n${readFileSync("worker/index.js", "utf8")}`);
