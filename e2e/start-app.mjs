import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const files = ["tsconfig.json", "next-env.d.ts"].map((name) => {
  try {
    return { name, text: readFileSync(name, "utf8") };
  } catch {
    return { name, text: null }; // next-env.d.ts isn't there on a fresh copy.
  }
});

const next = "node_modules/next/dist/bin/next";
const build = spawnSync(process.execPath, [next, "build"], {
  stdio: "inherit",
});
for (const { name, text } of files) {
  if (text !== null && readFileSync(name, "utf8") !== text) {
    writeFileSync(name, text);
  }
}
if (build.status !== 0) process.exit(build.status ?? 1);

const app = spawn(process.execPath, [next, "start", "-p", process.argv[2]], {
  stdio: "inherit",
});
app.on("exit", (code) => process.exit(code ?? 1));
