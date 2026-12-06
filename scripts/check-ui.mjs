// Keeps the "Paper" design pattern from drifting (see src/lib/tokens.css):
//  1. Colors are written only in src/lib/tokens.css. Other CSS uses its variables. The pet's
//     drawing in mascot.css is character art and may keep its palette between
//     `/* art: start */` and `/* art: end */`.
//  2. The UI draws symbols with <Icon> (src/lib/icons.tsx), never emoji.
// Run by `npm run lint`. Each error names the fix.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "..");
const src = join(root, "src");
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const files = walk(src);
const errors = [];

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/i;
for (const file of files.filter((f) => f.endsWith(".css"))) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (rel === "src/lib/tokens.css") continue;
  let art = false;
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    if (line.includes("/* art: start */")) art = true;
    if (line.includes("/* art: end */")) art = false;
    const code = line.replace(/\/\*.*?\*\//g, "");
    if (!art && COLOR.test(code)) {
      errors.push(`${rel}:${i + 1}: a color outside src/lib/tokens.css. Use a token such as var(--accent), or add one to tokens.css.`);
    }
  });
}

const EMOJI = /\p{Extended_Pictographic}/u;
for (const file of files.filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes(`${join("src", "test")}`))) {
  const rel = relative(root, file).replaceAll("\\", "/");
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    const comment = line.indexOf("//");
    if (EMOJI.test(comment < 0 ? line : line.slice(0, comment))) {
      errors.push(`${rel}:${i + 1}: an emoji in the UI. Use <Icon name="…" /> from src/lib/icons.tsx (add a path there if none fits), or plain words.`);
    }
  });
}

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\ncheck-ui: ${errors.length} problem${errors.length === 1 ? "" : "s"}`);
  process.exit(1);
}
console.log("check-ui: colors and icons follow the design pattern");
