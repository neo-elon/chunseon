import { execFileSync } from "node:child_process";
import { cpSync, copyFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const output = new URL("./dist/", import.meta.url);
execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: repo, stdio: "inherit" });
rmSync(output, { recursive: true, force: true });
cpSync(new URL("../public/", import.meta.url), output, {
  recursive: true,
  filter: (source) => !source.endsWith("/hwangdo-coast.webp"),
});
copyFileSync(new URL("../dist/server/index.js", import.meta.url), new URL("_worker.js", output));
