# Assistant Gateway – AI Coding Agent Instructions (Repo‑aware)

> This file is tailored to **this repository's actual structure**. Follow it when generating code, editing config, and writing tests. Keep changes incremental and respect the existing ESM (`.mjs`) codebase.

---

## 0) Repo facts (paths you MUST use)

**Top‑level dirs present in this repo:**  
- `.github/` (you are reading this)  
- `config/` (YAML configs, incl. `assistant.yaml`, `instances/`)  
- `prompts/` (system and instance prompts; e.g. `prompts/instances/kidsweb.md`)  
- `src/` (runtime code) with subfolders:\
  `src/plugins/` → adapters: `notes/`, `openhab/`, `openwrt/` \
  `src/instances/` → instance‑specific code: `kidsweb/` (e.g. `src/instances/kidsweb/kidsweb-adapter.mjs`) \
  `src/core/`, `src/utils/`, `src/cli/`, `src/server.mjs` \
- `test/` (integration/unit scripts)  
- `data/`, `models/`, `public/`, `secrets/`, `vectors.db` (runtime assets)

**Canonical adapter file paths:**  
- OpenWrt (generic): `src/plugins/openwrt/openwrt-adapter.mjs` (docs: `src/plugins/openwrt/openwrt-adapter.md`)  
- OpenHAB (generic): `src/plugins/openhab/openhab-adapter.mjs`  
- Notes (SQLite + vector search): `src/plugins/notes/`  
- KidsWeb (specialized instance): `src/instances/kidsweb/kidsweb-adapter.mjs`  
- Server entry: `src/server.mjs`

**Instance + prompts + config:**  
- Instance config: `config/instances/kidsweb.yaml`  
- Instance prompt: `prompts/instances/kidsweb.md`  
- Global notes config: `config/instances/global_notes.yaml`  
- Global notes prompt: `prompts/instances/global_notes.md`  
- Main assistant config: `config/assistant.yaml`

---

## 1) Core principles

### Separation of concerns
- **Plugins** = technology adapters (HOW to talk to systems).  
- **Instances** = concrete deployments/config of plugins (WHAT/WHERE).  
- **Domains** = conversational topics (ABOUT WHAT).  
- **Never mix** instance‑specific logic inside generic plugins. Prefer delegation and helpers.

### Language
- **Always answer in the user’s language** (SK/EN/CZ), incl. code comments and docs.

### ESM only
- Project uses **Node.js ESM** (`.mjs`). **Do not introduce TypeScript** or CommonJS in runtime code.

### Notes I/O (CRITICAL RULE)
- **ALL notes operations MUST go via** `call_tool(plugin="notes", ...)`.  
  Never touch DB files directly; never read/write `vectors.db` yourself in runtime code.

---

## 2) Development commands (use these in examples)
- Start server: `node src/server.mjs` (or project‑specific CLI in `src/cli/` if present).  
- Generic OpenWrt adapter tests: `node test/test-generic-openwrt.mjs`  
- KidsWeb adapter tests: `bash test/test-kidsweb-adapter.sh` and `node test/test-kidsweb-http.mjs`  
- Vector/semantic tests: `bash test/test-semantic-search.sh` (adjust paths only if needed)

> **PowerShell caveat:** Avoid multi‑line SSH commands with mixed quotes; prefer single‑line or bash scripts. On Linux/Raspberry Pi, use standard SSH and backgrounding (`nohup ... &`).

---

## 3) Policy‑aware routing (what to implement)

### Goal
Add **RBAC/ABAC pre‑filter**, **domain signals** (keywords/regex/capabilities), **disambiguation** when scores are close, and **learning from feedback** (priors + PMI keyword weights). Keep backward compatibility.

### 3.1 Config changes (edit `config/assistant.yaml` only, keep keys stable)
- Add `auth.roles` and `auth.policies.domains|plugins` (roles: `admin`, `parent`, `guest`, `kid`), `enforcement: pre_filter`.
- Under `domains_router` add:
  - `router.scoring.weights`: `semantic_sim`, `keyword_bm25`, `prior_last_domain`, `capability_match` and `margin_delta: 0.06`.
  - `disambiguation.enabled`, `ask_if_margin_below: 0.06`, and SK template:
    ```
    Vyzerá, že môže ísť o viac oblastí: {{candidates}}.
    Mám to riešiť skôr ako **{{option_a}}** alebo **{{option_b}}**?
    ```
  - `fallback_domain: "general"`.
  - `learning.feedback.log_store.file: "./var/routing_feedback.jsonl"`, `privacy.hash_terms: true`.
- For each domain (`my-smarthome`, `my-intranet`) add `signals` block:
  - `keywords.positive|negative` (SK terms)
  - `regex` (simple patterns)
  - `capabilities.allow|deny`
  - `disambiguation_hints`

### 3.2 Router modules to add (ESM `.mjs` in `src/router/`)
Create these files and keep them tiny and focused:
- `src/router/rbac.mjs` → resolve role from `ctx` and **pre‑filter** domains via `auth.policies`.
- `src/router/signals.mjs` → compute keyword/regex score (simple BM25‑ish, additive).
- `src/router/scorer.mjs` → final linear score with weights; sort candidates.
- `src/router/disambig.mjs` → if Δscore < `margin_delta`, return `{ action: "ask_user", message, options }` with localized template + hints.
- `src/router/route.mjs` → glue: eligible → candidates (semantic + signals + prior + capability) → score → disambiguation or final → `fallback_domain`.

> **Do not** change existing plugins. The router consumes the **already existing** plugin APIs and `config/assistant.yaml`.

### 3.3 Learning (offline script)
- Create `services/learning/feedback_collector.py`:
  - Read `var/routing_feedback.jsonl` (append‑only log).
  - Compute per‑domain **priors** and **PMI‑like** keyword weights.
  - Output `services/learning/weights.yaml` (used by scorer to adjust signal weights).

### 3.4 Acceptance tests
1) Role `kid` must not see/route to `my-smarthome` (filtered by RBAC).  
2) `"zmeň heslo na wifi"` → `my-intranet` is the top candidate.  
3) If Δscore < `0.06`, router returns `action="ask_user"` with two options.  
4) After ≥20 feedback entries, `services/learning/weights.yaml` contains non‑zero priors and keyword weights.  
5) **All** notes operations go through `call_tool(plugin="notes", ...)`.

---

## 4) Instances vs. plugins (this repo’s exact split)

- **Generic OpenWrt adapter**
  - Code: `src/plugins/openwrt/openwrt-adapter.mjs`
  - Docs: `src/plugins/openwrt/openwrt-adapter.md`
  - Purpose: shared SSH/HTTP patterns for OpenWrt‑based instances.

- **KidsWeb instance (extends OpenWrt)**
  - Code: `src/instances/kidsweb/kidsweb-adapter.mjs`
  - Config: `config/instances/kidsweb.yaml`
  - Prompt: `prompts/instances/kidsweb.md`
  - Tests: `test/test-kidsweb-adapter.sh`, `test/test-kidsweb-http.mjs`

- **Notes (global)**
  - Code: `src/plugins/notes/`
  - Config: `config/instances/global_notes.yaml`
  - Prompt: `prompts/instances/global_notes.md`
  - Storage: `vectors.db` (managed by plugin; do not edit directly)

- **OpenHAB**
  - Code: `src/plugins/openhab/openhab-adapter.mjs`
  - Instances: see `config/instances/*.yaml` when added

---

## 5) Style & safety checklist (enforce while generating code)

- **ESM imports** only (`import x from './y.mjs'`). Use relative paths within `src/`.
- **No hardcoded secrets**. Use instance YAML under `config/instances/`.
- **Idempotent scripts**: test files should not mutate persistent state unless explicit.
- **Logs**: write runtime logs (if needed) under `data/` or `var/` (not root).
- **CI‑friendly**: keep deterministic outputs and small diffs.
- **Privacy**: if you collect tokens for learning, hash them (salted). Never log raw secrets.

---

## 6) Few‑shot signals (Slovak, tune as needed)

- `my-smarthome.keywords.positive` = `["svetlo","svetlá","žiarovka","roleta","žalúzia","scéna","kúrenie","termostat","izba","zigbee","z-wave","zásuvka"]`  
- `my-smarthome.keywords.negative` = `["ssid","wifi","wan","dhcp","firewall","port","kvóta","kidsweb","vpn"]`  

- `my-intranet.keywords.positive` = `["wifi","ssid","heslo","dhcp","wan","firewall","port","kvóta","blokovanie","kidsweb","vpn","openwrt"]`  
- `my-intranet.keywords.negative` = `["svetlo","žiarovka","roleta","scéna","termostat","zigbee","z-wave"]`  

**Regex examples:**  
- `(zapni|vypni)\s+(svetlo|svetl[oa])`  
- `(zdvihni|spusť)\s+(rolet[uay])`  
- `(zmeň|nastav)\s+(heslo|password)\s+(na|pre)\s+(wifi|ssid)`  
- `(otvor|presmeruj)\s+port`

**Capabilities:**  
- `my-smarthome.allow = ["lights","scenes","blinds","switch","thermostat","presence","zigbee","zwave","camera_snapshot"]`  
- `my-intranet.allow = ["ssid","wifi_password","dhcp","wan","firewall","port_forward","qos","quota","content_filter","device_block","vpn"]`

---

## 7) Don’ts (common pitfalls)

- ❌ Do **not** import TypeScript or CommonJS modules into runtime.  
- ❌ Do **not** move instance logic into generic plugins.  
- ❌ Do **not** directly read/write `vectors.db` or any notes storage. Use the notes plugin API via `call_tool`.  
- ❌ Do **not** add new top‑level folders; stay within existing structure.  
- ❌ Do **not** rely on Windows PowerShell multiline SSH with mixed quotes.

---

## 8) References (existing in this repo)

- Architecture overview: `ARCHITECTURE.md`  
- Project structure: `PROJECT_STRUCTURE.md`  
- OpenWrt adapter docs: `src/plugins/openwrt/openwrt-adapter.md`  
- KidsWeb: `config/instances/kidsweb.yaml`, `prompts/instances/kidsweb.md`, `src/instances/kidsweb/kidsweb-adapter.mjs`

---

## 9) Ready‑made tasks for Copilot Chat (copy/paste)

**A. Update `config/assistant.yaml`**  
> „Uprav `config/assistant.yaml` podľa sekcie *3.1 Config changes*. Zachovaj existujúce kľúče, vlož nové bloky (`auth`, `domains_router.router.scoring`, `disambiguation`, `learning.feedback`, `domains[*].signals`). Vráť celý YAML.“

**B. Create router modules**  
> „Vytvor `src/router/rbac.mjs`, `signals.mjs`, `scorer.mjs`, `disambig.mjs`, `route.mjs` podľa sekcie *3.2 Router modules*. Použi ESM `.mjs`, JSDoc, export default. Nezavádzaj externé závislosti.“

**C. Learning script**  
> „Vytvor `services/learning/feedback_collector.py` podľa sekcie *3.3 Learning*. Žiadne externé knižnice. Vstup `var/routing_feedback.jsonl`, výstup `services/learning/weights.yaml`.“

**D. Mini CLI**  
> „Vytvor `src/router/cli.mjs` s argumentom `--msg`, ktorý zavolá route a vypíše výsledok + top kandidátov.“

---

## 10) Performance notes (rule‑of‑thumb)

- HTTP ops: ~100–300 ms  
- SSH ops: ~500–1000 ms (handshake overhead)  
- Vector reindex small set: ~500–800 ms  
- LLM/Embeddings: additional latency; keep calls minimal in the hot path
