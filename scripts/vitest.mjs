// Launch Vitest from a working directory with an upper-case drive letter.
// On Windows, starting from "c:\project" makes Vitest load two copies of its runner
// ("Cannot read properties of undefined (reading 'config')"). Elsewhere this is a no-op.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const require = createRequire(path.join(cwd, "package.json"));
const bin = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const result = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(result.status ?? 1);
