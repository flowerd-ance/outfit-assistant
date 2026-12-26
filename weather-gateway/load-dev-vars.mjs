import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function loadDevVars() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), ".dev.vars");
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const sep = line.indexOf("=");
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    if (process.env[key] != null) continue;
    let value = line.slice(sep + 1).trim();
    if (value.length >= 2 && value[0] === value[value.length - 1] && (value[0] === "\"" || value[0] === "'")) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
