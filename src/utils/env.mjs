import fs from "fs";
export function readSecret(name, def=null) {
  const f = `/run/secrets/${name}`;
  if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  if (process.env[name]) return process.env[name];
  if (def !== null) return def;
  throw new Error(`Missing secret/env: ${name}`);
}
