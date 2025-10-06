#!/usr/bin/env bash
set -euo pipefail

mkdir -p config/plugins.d src/core/{exec,semantic,tools} src/plugins/{drivers,notes,openhab,openwrt} src/utils src/cli vecdb data secrets public

# ---------- .gitignore ----------
cat > .gitignore <<'EOF'
node_modules/
npm-debug.log*
yarn.lock
.pnpm-store/
.env
secrets/
data/
vecdb/
*.db
*.tar
.DS_Store
EOF

# ---------- .env.example ----------
cat > .env.example <<'EOF'
# OpenAI
OPENAI_API_KEY=sk-REPLACE
OPENAI_MODEL=gpt-5-thinking
EMBED_MODEL=text-embedding-3-small

# openHAB
OPENHAB_TOKEN=ohp_REPLACE
OPENHAB_BASE_URL=http://localhost:8080

# OpenWrt
OPENWRT_HOST=root@192.168.40.1
OPENWRT_KEY=/run/secrets/OPENWRT_KEY

# Notes (SQLite)
NOTES_DSN=file:./data/assistant.db

# Server
PORT=8088
EOF

# ---------- package.json ----------
cat > package.json <<'EOF'
{
  "name": "assistant-gateway",
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "start": "node src/server.mjs",
    "dev": "NODE_ENV=development node src/server.mjs",
    "build-index": "node src/cli/build-index.mjs",
    "ask": "node src/cli/ask.mjs \"Aká je teplota v obývačke?\""
  },
  "dependencies": {
    "better-sqlite3": "^9.4.1",
    "express": "^4.19.2",
    "openai": "^4.57.0",
    "yaml": "^2.5.1"
  }
}
EOF

# ---------- README ----------
cat > README.md <<'EOF'
# Assistant Gateway

Modulárny asistent s architektúrou **semantic → exec (get|set)**:
- **core**: notes (SQLite) + semantic cez **OpenAI embeddings**
- **pluginy**: openhab (REST), openwrt (SSH), … (oddelené YAML + kód)
- tajomstvá výhradne v `.env` / `/run/secrets/*`
- jednoduchý web klient v `public/` na `/assistant`

## Rýchly štart
```bash
cp .env.example .env
npm i
npm run build-index
npm start
# → http://localhost:8088/assistant
```

## CLI test
```bash
npm run ask
```
EOF

# ---------- Dockerfile ----------
cat > Dockerfile <<'EOF'
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm i --omit=dev
COPY config ./config
COPY src ./src
COPY public ./public
EXPOSE 8088
CMD ["npm","start"]
EOF

# ---------- compose.yaml ----------
cat > compose.yaml <<'EOF'
services:
  gateway:
    build: .
    env_file: [.env]
    environment:
      NODE_ENV: production
    volumes:
      - ./config:/app/config:ro
      - ./public:/app/public:ro
      - ./data:/app/data
      - ./vecdb:/app/vecdb
      - ./secrets:/run/secrets:ro
    ports:
      - "8088:8088"
    restart: unless-stopped
EOF

# ---------- system prompt ----------
cat > config/system_prompt.md <<'EOF'
Si domáci asistent pre viac domén (pluginov). Postupuj v dvoch krokoch:
1) Zavolaj `semantic_map` s pôvodnou vetou, vyber len kandidátov so skóre ≥ min_confidence.
2) Zavolaj `exec` s `mode:"get"|"set"`, `domain`, `keys` (GET podporuje batch).
Routing: drž sa jednej domény, pokiaľ používateľ výslovne nechce viac. Bez výslovnej žiadosti nerob "set".
EOF

# ---------- main config ----------
cat > config/assistant.config.yaml <<'EOF'
version: 1

core:
  notes:
    dsn: "${NOTES_DSN:-file:./data/assistant.db}"
    table: "notes"
    key_col: "key"
    value_col: "value"

semantic:
  provider: openai
  openai:
    model: "${EMBED_MODEL:-text-embedding-3-small}"
    min_confidence: 0.70
    top_k: 6

responses:
  model: "${OPENAI_MODEL:-gpt-5-thinking}"
  system_prompt_path: "./config/system_prompt.md"

plugins:
  - name: notes
    config: "./config/plugins.d/notes.yaml"
    enabled: true
  - name: openhab
    config: "./config/plugins.d/openhab.yaml"
    enabled: true
  - name: openwrt
    config: "./config/plugins.d/openwrt.yaml"
    enabled: true
EOF

# ---------- plugin configs ----------
cat > config/plugins.d/openhab.yaml <<'EOF'
driver: rest
connection:
  base_url: "${OPENHAB_BASE_URL:-http://localhost:8080}"
  auth:
    type: bearer
    token_env: "OPENHAB_TOKEN"
ops:
  get:
    Living_Temperature:
      method: GET
      path: "/rest/items/Living_Temperature/state"
      parse: { number: true, unit: "°C" }
      synonyms: ["teplota v obývačke","stupne v obývačke","living temperature"]
      doc: "Aktuálna teplota v obývačke."
    Bedroom_Temperature:
      method: GET
      path: "/rest/items/Bedroom_Temperature/state"
      parse: { number: true, unit: "°C" }
      synonyms: ["teplota v spálni","stupne v spálni"]
      doc: "Aktuálna teplota v spálni."
  set:
    Living_Light:
      method: POST
      path: "/rest/items/Living_Light"
      body_template: "${value}"
      content_type: "text/plain"
      required_params: ["value"]
      synonyms: ["rozsvieť obývačku","zhasni obývačku","svetlo v obývačke"]
      doc: "Zap./vyp. svetla v obývačke."
EOF

cat > config/plugins.d/openwrt.yaml <<'EOF'
driver: ssh
connection:
  host: "${OPENWRT_HOST}"
  key_path: "${OPENWRT_KEY:/run/secrets/OPENWRT_KEY}"
  options: ["-o","BatchMode=yes","-o","StrictHostKeyChecking=accept-new"]
ops:
  get:
    wan_ip:
      cmd: "ubus call network.interface.wan status | jsonfilter -e '@.ipv4_address[0].address'"
      synonyms: ["wan ip","verejná ip","moja ip"]
      doc: "Verejná IPv4 adresa."
    net_blocked:
      cmd: "/usr/local/bin/kidsctl.sh blocked"
      synonyms: ["kto je blokovaný","zablokované ip"]
      doc: "Zoznam blokovaných IP."
  set:
    net_block:
      cmd_template: "/usr/local/bin/kidsctl.sh block ${ip}"
      required_params: ["ip"]
      param_types: { ip: "ipv4" }
      confirm: true
      synonyms: ["zablokuj internet","block {ip}","odpoj {ip}"]
      doc: "Zablokovať IP."
    net_unblock:
      cmd_template: "/usr/local/bin/kidsctl.sh unblock ${ip}"
      required_params: ["ip"]
      param_types: { ip: "ipv4" }
      synonyms: ["odblokuj internet","unblock {ip}","pusti na net"]
      doc: "Odblokovať IP."
EOF

cat > config/plugins.d/notes.yaml <<'EOF'
driver: sqlite
connection:
  dsn: "${NOTES_DSN:-file:./data/assistant.db}"
  table: "notes"
  key_col: "key"
  value_col: "value"
ops:
  get:
    note_by_key:
      query: "SELECT * FROM notes WHERE key = :key LIMIT 1"
      required_params: ["key"]
      synonyms: ["zisti poznámku","note get","čo je pod kľúčom"]
      doc: "Jedna poznámka podľa kľúča."
    notes_by_prefix:
      query: "SELECT * FROM notes WHERE key LIKE :prefix || '%'"
      required_params: ["prefix"]
      synonyms: ["vyhľadá poznámky","list device.","search notes"]
      doc: "Poznámky podľa prefixu."
  set:
    note_set:
      mutation: |
        INSERT INTO notes(key,value,tags,created_at)
        VALUES(:key,:value,:tags,CAST(strftime('%s','now') AS INT))
        ON CONFLICT(key) DO UPDATE SET value=:value, tags=:tags;
      required_params: ["key","value"]
      synonyms: ["ulož poznámku","zapamätaj si"]
      doc: "Ulož/aktualizuj poznámku."
    note_delete:
      mutation: "DELETE FROM notes WHERE key=:key"
      required_params: ["key"]
      synonyms: ["zabudni","vymaž poznámku"]
      doc: "Vymaž poznámku."
EOF

# ---------- utils ----------
cat > src/utils/env.mjs <<'EOF'
import fs from "fs";
export function readSecret(name, def=null) {
  const f = `/run/secrets/${name}`;
  if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  if (process.env[name]) return process.env[name];
  if (def !== null) return def;
  throw new Error(`Missing secret/env: ${name}`);
}
EOF

cat > src/utils/logger.mjs <<'EOF'
export const log = (...a)=>console.log("[gw]",...a);
export const err = (...a)=>console.error("[gw]",...a);
EOF

# ---------- core loader ----------
cat > src/core/loader.mjs <<'EOF'
import fs from "fs";
import YAML from "yaml";

function expandEnv(val) {
  if (typeof val === "string") {
    return val.replace(/\$\{([A-Z0-9_]+)(?::-(.*?))?\}/g, (_, v, dflt) => {
      const env = process.env[v];
      return env !== undefined ? env : (dflt !== undefined ? dflt : "${"+v+"}");
    });
  } else if (Array.isArray(val)) return val.map(expandEnv);
  else if (val && typeof val === "object") {
    const o={}; for (const [k,v] of Object.entries(val)) o[k]=expandEnv(v); return o;
  }
  return val;
}

export function loadConfig() {
  const main = YAML.parse(fs.readFileSync("./config/assistant.config.yaml","utf8"));
  const cfg = expandEnv(main);
  cfg.plugins = (cfg.plugins || []).filter(p => p.enabled !== false).map(p => ({
    ...p,
    configResolved: expandEnv(YAML.parse(fs.readFileSync(p.config,"utf8")))
  }));
  return cfg;
}
EOF

# ---------- semantic provider (OpenAI) ----------
cat > src/core/semantic/provider-openai.mjs <<'EOF'
import OpenAI from "openai";
import { readSecret } from "../../utils/env.mjs";
const client = new OpenAI({ apiKey: readSecret("OPENAI_API_KEY") });

export async function embedOpenAI(texts, model) {
  const r = await client.embeddings.create({ model, input: texts });
  return r.data.map(d => d.embedding);
}
EOF

# ---------- semantic index ----------
cat > src/core/semantic/index.mjs <<'EOF'
import fs from "fs";
import { embedOpenAI } from "./provider-openai.mjs";

export function enumerateCandidates(cfg) {
  const out=[];
  for (const p of cfg.plugins) {
    const dom = p.name;
    const ops = p.configResolved.ops || {};
    for (const mode of ["get","set"]) {
      for (const [key,op] of Object.entries(ops[mode] || {})) {
        const text = [ ...(op.synonyms||[]), op.doc||"", dom, mode, key ].join(" | ");
        out.push({ id:`${dom}:${mode}:${key}`, domain:dom, key, mode, required_params: op.required_params||[], text });
      }
    }
  }
  return out;
}

export async function buildIndex(cfg) {
  const cands = enumerateCandidates(cfg);
  const embs = await embedOpenAI(cands.map(c=>c.text), cfg.semantic.openai.model);
  const index = cands.map((c,i)=>({ ...c, vec: embs[i] }));
  fs.writeFileSync("./vecdb/index.json", JSON.stringify(index));
  return index.length;
}

function cosine(a,b){let s=0,na=0,nb=0;for(let i=0;i<a.length;i++){s+=a[i]*b[i];na+=a[i]*a[i];nb+=b[i]*b[i];}return s/Math.sqrt(na*nb);}

let _idx=null;
function ensureIndex(){
  if (_idx) return _idx;
  if (!fs.existsSync("./vecdb/index.json")) throw new Error("Missing vecdb/index.json. Run `npm run build-index`.");
  _idx = JSON.parse(fs.readFileSync("./vecdb/index.json","utf8"));
  return _idx;
}

export async function semanticQuery(cfg, query) {
  const idx = ensureIndex();
  const [qvec] = await embedOpenAI([query], cfg.semantic.openai.model);
  const scored = idx.map(x=>({ ...x, score: cosine(qvec, x.vec) }))
    .sort((a,b)=>b.score-a.score)
    .slice(0, cfg.semantic.openai.top_k || 6)
    .filter(x => x.score >= (cfg.semantic.openai.min_confidence || 0.7));
  return {
    results: scored.map(x=>({
      domain: x.domain, key: x.key, suggested_mode: x.mode,
      required_params: x.required_params, score: Number(x.score.toFixed(3))
    }))
  };
}
EOF

# ---------- CLI ----------
cat > src/cli/build-index.mjs <<'EOF'
import { loadConfig } from "../core/loader.mjs";
import { buildIndex } from "../core/semantic/index.mjs";
const cfg = loadConfig();
const n = await buildIndex(cfg);
console.log(`Index built: ${n} candidates → vecdb/index.json`);
EOF

cat > src/cli/ask.mjs <<'EOF'
import { loadConfig } from "../core/loader.mjs";
import { semanticQuery } from "../core/semantic/index.mjs";
const q = process.argv.slice(2).join(" ") || "Aká je teplota v obývačke?";
const cfg = loadConfig();
const res = await semanticQuery(cfg, q);
console.log(JSON.stringify(res, null, 2));
EOF

# ---------- server (Express) ----------
cat > src/server.mjs <<'EOF'
import fs from "fs";
import express from "express";
import { loadConfig } from "./core/loader.mjs";
import { semanticQuery, buildIndex } from "./core/semantic/index.mjs";

const app = express();
app.use(express.json());

// Static client under /assistant
app.use("/assistant", express.static("public", { maxAge: "1h", index: "index.html" }));

// API: simple semantic demo (later: orchestration & exec)
app.post("/api/ask", async (req, res) => {
  try {
    const q = (req.body?.q || "").toString();
    if (!q) return res.status(400).json({ error: "Missing q" });
    const cfg = loadConfig();
    // auto-build if index missing
    if (!fs.existsSync("./vecdb/index.json")) await buildIndex(cfg);
    const r = await semanticQuery(cfg, q);
    const best = r.results[0];
    const text = best
      ? `Najbližšie: ${best.domain}:${best.key} (${best.suggested_mode}), score ${best.score}`
      : "Nenašiel som žiadny vhodný cieľ. Skús to upresniť.";
    res.json({ text, candidates: r.results });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e) });
  }
});

// Root redirect to client
app.get("/", (_req, res) => res.redirect("/assistant/"));

const PORT = Number(process.env.PORT || 8088);
app.listen(PORT, () => console.log(`[gw] UI: http://localhost:${PORT}/assistant`));
EOF

# ---------- PUBLIC (client) ----------
cat > public/index.html <<'EOF'
<!doctype html>
<html lang="sk">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Assistant</title>
  <link rel="manifest" href="/assistant/manifest.webmanifest" />
  <link rel="icon" href="/assistant/favicon.ico">
  <meta name="theme-color" content="#0b1220" />
<style>
  :root{
    --bg:#0b1220; --card:#111827; --line:#1f2937; --text:#e5e7eb;
    --muted:#9ca3af; --accent:#2563eb; --accent-2:#60a5fa;
  }
  *{box-sizing:border-box}
  body{font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;background:var(--bg);color:var(--text);margin:0;padding:24px}
  .card{max-width:980px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px}
  h1{margin:0 0 16px 0;font-weight:700;letter-spacing:.3px}
  .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
  .prompt{flex:1 1 560px;min-width:320px;height:56px;padding:14px 16px;border-radius:14px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:18px}
  .btn{height:56px;padding:0 18px;border-radius:14px;border:1px solid var(--line);background:#1f2937;color:var(--text);cursor:pointer;display:inline-flex;align-items:center;gap:10px}
  .btn:hover{border-color:var(--accent-2)}
  .btn-primary{background:var(--accent);border-color:var(--accent)}
  .btn-primary:hover{background:var(--accent-2);border-color:var(--accent-2)}
  .btn-icon{width:56px;min-width:56px;padding:0;justify-content:center;font-size:22px}
  .switch{display:inline-flex;align-items:center;gap:10px;height:56px;padding:0 14px;border:1px solid var(--line);border-radius:14px;background:#1f2937;color:var(--text);user-select:none;cursor:pointer}
  .switch input{appearance:none;width:22px;height:22px;border-radius:6px;border:1px solid var(--line);display:grid;place-items:center;background:var(--bg)}
  .switch input:checked{background:var(--accent)}
  .switch .ico{font-size:20px;opacity:.9}
  .small{opacity:.8;margin-top:6px}
  .log{margin-top:16px;display:flex;flex-direction:column;gap:8px;max-height:62vh;overflow:auto}
  .item{padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--bg)}
  .item pre{background:var(--bg);border:1px solid var(--line);padding:8px;border-radius:12px;overflow:auto}
</style>
</head>
<body>
  <div class="card">
    <h1>Domáci asistent</h1>
    <div class="row">
      <input id="input" class="prompt" type="text" placeholder="Napr.: Ukáž blokované zariadenia" />
      <button id="send" class="btn btn-primary">Odoslať</button>
      <button id="mic" class="btn btn-icon" title="Hovoriť" aria-label="Hovoriť">🎤</button>
      <label class="switch" title="Hlasový výstup">
        <span class="ico">🔊</span>
        <input id="tts" type="checkbox" checked />
      </label>
    </div>
    <div class="small" id="status">Pripravené.</div>
    <div class="log" id="log"></div>
  </div>
<script src="https://cdn.jsdelivr.net/npm/marked/lib/marked.umd.js"></script>
<script src="/assistant/app.js?v=10"></script>
<script>
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/assistant/sw.js');
  } else {
    console.warn('SW vypnutý (nie je secure context)');
  }
</script>
</body>
</html>
EOF

cat > public/app.js <<'EOF'
(() => {
  const $ = (s)=>document.querySelector(s);
  const input = $('#input'), send = $('#send'), log = $('#log'), status = $('#status'), mic = $('#mic'), tts = $('#tts');

  async function apiAsk(q){
    const r = await fetch('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ q }) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }

  function addLog(title, body){
    const div = document.createElement('div');
    div.className = 'item';
    div.innerHTML = `<strong>${title}</strong><pre>${body}</pre>`;
    log.prepend(div);
  }

  async function onSend(){
    const q = (input.value || '').trim();
    if (!q) return;
    status.textContent = '🧠 Premýšľam...';
    send.disabled = true;
    try {
      const res = await apiAsk(q);
      addLog(q, JSON.stringify(res, null, 2));
      if (tts.checked && 'speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(res.text);
        u.lang = 'sk-SK';
        speechSynthesis.speak(u);
      }
      status.textContent = '✅ Hotovo';
    } catch(e){
      status.textContent = '❌ Chyba';
      addLog('Chyba', String(e));
    } finally {
      send.disabled = false;
    }
  }

  send.addEventListener('click', onSend);
  input.addEventListener('keydown', (e)=>{ if (e.key==='Enter') onSend(); });

  // jednoduchý mic (Web Speech API – nemusí byť dostupný vo všetkých prehliadačoch)
  mic.addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert('SpeechRecognition nie je podporované');
    const rec = new SR();
    rec.lang = 'sk-SK';
    rec.onresult = (e) => {
      const tx = e.results[0][0].transcript;
      input.value = tx;
      onSend();
    };
    rec.onerror = (e) => console.warn(e);
    rec.start();
  });
})();
EOF

cat > public/manifest.webmanifest <<'EOF'
{
  "name": "Assistant",
  "short_name": "Assistant",
  "start_url": "/assistant/",
  "display": "standalone",
  "background_color": "#0b1220",
  "theme_color": "#0b1220",
  "icons": [
    { "src": "/assistant/favicon.png", "sizes": "192x192", "type": "image/png" }
  ]
}
EOF

cat > public/sw.js <<'EOF'
// very tiny cache
self.addEventListener('install', e => {
  e.waitUntil(caches.open('assistant-v1').then(c => c.addAll([
    '/assistant/',
    '/assistant/index.html',
    '/assistant/app.js',
    '/assistant/manifest.webmanifest'
  ])));
});
self.addEventListener('fetch', e => {
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
EOF

# placeholders for favicons
: > public/favicon.ico
: > public/favicon.png

echo "✅ Scaffold hotový.
Ďalšie kroky:
  1) cp .env.example .env   # doplň OPENAI_API_KEY, OPENHAB_TOKEN, OPENWRT_HOST/KEY
  2) npm i
  3) npm run build-index
  4) npm start   → http://localhost:${PORT:-8088}/assistant
  5) (voliteľne) docker compose up --build -d
  6) git init && git add . && git commit -m 'init' && gh repo create assistant-gateway --public --source=. --push
"
