// `tauri build` refuses to bundle when the Rust tauri crate and the @tauri-apps npm packages are on
// different major.minor releases. npm and Cargo updates arrive in separate Dependabot PRs, so check here.
import { readFileSync } from "node:fs";

const lock = readFileSync(new URL("../src-tauri/Cargo.lock", import.meta.url), "utf8");
const crate = lock.match(/\[\[package\]\]\r?\nname = "tauri"\r?\nversion = "([^"]+)"/)?.[1];
const npmLock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
const minor = (v) => v.split(".").slice(0, 2).join(".");

const mismatched = ["@tauri-apps/api", "@tauri-apps/cli"]
  .map((name) => [name, npmLock.packages[`node_modules/${name}`]?.version])
  .filter(([, v]) => !crate || !v || minor(v) !== minor(crate));
if (mismatched.length) {
  console.error(`Rust crate tauri ${crate} does not match ${mismatched.map(([n, v]) => `${n} ${v}`).join(", ")}.`);
  console.error("Bump them to the same major.minor release, or `tauri build` fails.");
  process.exit(1);
}
console.log(`tauri ${crate} matches @tauri-apps/api and @tauri-apps/cli`);
