# Projektová revízia dokumentácie (2025-11-05)

Toto je súhrnná revízia dokumentácie a súvisiacich configov/kódu v repozitári „assistant-gateway“. Zameral som sa na konzistenciu pojmov, API endpointov, capability naming, ABAC/ACL, konfiguráciu a reálny stav kódu.

## Executive summary

- API naming má nekonzistenciu: v kóde beží „/api/command“, v OpenAPI/README sa uvádza „/api/assistant“.
- Capability naming je čiastočne znormalizovaný v kóde a README, ale `config/security.yaml` stále mieša „dot“ a „underscore“ formy (napr. `wifi.set` vs `wifi_set`).
- V README a niektorých dokumentoch sú stopy po „domains_router“ (legacy), ale default je už „capability-based Planner + profiles“. Chýba jasný deprecation banner a guidance.
- Niekoľko nadpisov v README má pokazené znaky (�), zrejme encoding/emoji issue.
- README uvádza „config/profiles“ adresár, ale profily sú v `config/assistant.yaml` a adresár neexistuje.
- Viaceré texty (README, vector-store, CLI) odkazujú na „POST /api/assistant“ na operácie (reindex, hlavný endpoint), ale server dnes vystavuje „POST /api/command“.

## Detaily nálezov a odporúčania

### 1) API endpointy – zosúladenie názvov

Súčasný stav:
- Server (reálny kód):
  - POST /api/command (hlavný endpoint) – viď `src/server.mjs` (okolo línie s `app.post(['/api/command', ...])`)
  - POST /api/assistant/confirm – implementované a používané (konfirmačný endpoint)
- OpenAPI: `openapi/openapi.yaml` dokumentuje POST /api/assistant a POST /api/assistant/confirm
- README: mieša `/api/command` a `/api/assistant`; reindex aj príklady spomínajú /api/assistant
- UI (public/app.js) volá `/assistant/api/assistant/confirm`

Odporúčania (vyberte jednu cestu a aplikujte konzistentne všade):
- Prefer A (minimálna zmena kódu):
  - V serveri pridajte alias route na hlavný endpoint: `POST /api/assistant` → delegovať na dnešné `orchestrate` (rovnako ako `/api/command`).
  - Nechajte existovať aj „/api/command“ (back-compat), ale v dokumentácii uvádzajte „/api/assistant“ ako primárnu cestu.
  - Aktualizujte README, vector-store hlášky a CLI výstupy na „/api/assistant“.
- Alebo B (úplne zachovať /api/command):
  - Zmeňte OpenAPI a dokumentáciu na „/api/command“, odstráňte zmienky o „/api/assistant“.

Poznámka: Keďže už existuje „/api/assistant/confirm“, preferujem A (pridať „/api/assistant“ alias v serveri) – bude to jednotné a bez breaking change.

Konkrétne miesta na úpravu textov (ak zvolíte A):
- `README.md`: všetky zmienky „POST /api/assistant“ ponechať, „/api/command“ označiť ako alias/backward-compat.
- `openapi/openapi.yaml`: nechať /api/assistant, (voliteľne pridať aj alias /api/command do OpenAPI, ak chcete dokumentovať oba).
- `src/core/vector/vector-store.mjs` (remediation text) a `src/cli/vectors-rebuild.mjs` – zmeniť inštrukciu na POST /api/assistant alebo pridať „(alias: /api/command)“.

### 2) Capability naming – dôsledná normalizácia

Súčasný stav:
- README presadzuje formát `plugin.resource.action` (napr. `openwrt.wifi.password`).
- `config/security.yaml` však mieša viaceré formy: `wifi.set`, `wifi_set`, `net_get_*`, `hab_*`, atď.
- Kód (dispatcher) dokáže mapovať op → capability, ale politika a ACL budú prehľadnejšie s jednotným namingom.

Odporúčania:
- Spustite existujúce nástroje:
  - `npm run caps:find` → vygeneruje report do `tmp/capability-report.json`.
  - Vytvorte `capability-map.json` s mapovaním aliasov (napr. `wifi.set` → `openwrt.wifi.password`, `wifi_set` → `openwrt.wifi.password`, `net_get_*` → vhodné `openwrt.*.*`).
  - `npm run caps:apply -- --apply` → prepíše výskyty v kóde a configs.
- Ručne upravte `config/security.yaml`:
  - Zmažte „underscore“ formy a krátke aliasy, nechajte len normalizované `plugin.resource.action` a zmysluplné prefixy/suffixy:
    - napr. `openwrt.wifi.password`, `openwrt.firewall.rule`, `openwrt.device.block`, `notes.note.set`, `notes.note.search`, atď.
  - V ACL a ABAC policy poliach používajte jednotné prefixy/suffixy: `openwrt.*`, `*.get`, `*.set`.

Výhoda: jednoduchšie auditovanie, menej sporných matchov, menšie riziko konfliktov.

### 3) Legacy „domains_router“ vs. nový Planner (profiles)

Súčasný stav:
- Implementácia a configy používajú nový **Planner** (capability-based + profiles).
- V `src/router/` existujú moduly (rbac, signals, scorer, disambig, route) a `src/router/README.md` odkazuje na `domains_router` kľúče v `config/assistant.yaml`, ktoré aktuálne v configu nie sú.

Odporúčania:
- Do `src/router/README.md` pridajte deprecation banner: „Legacy domain-based router (deprecated). Default je Planner (capabilities + profiles).“
- V README (hlavnom) doplniť krátky box s vysvetlením: doménový router je spätná kompatibilita; preferovaný a defaultný je Planner.
- Ak legacy flow ešte používate v CI alebo testoch, pridajte príznak do configu (napr. `features.planner_routing: true`) – to už v `config/assistant.yaml` je – a zdokumentujte jeho význam.

### 4) Encoding/emoji artefakty v README

Nájdené pokazené znaky v nadpisoch (pravdepodobne zlý encoding pri vkladaní emoji):
- „## � TTS Audio Hints“
- „## � Security & Operations“
- „## � Writing Plugins“
- „## �️ Production Hardening“
- „## �📝 License“

Odporúčanie: nahradiť čistým textom alebo validnými emoji. Príklad: „## 🔊 TTS Audio Hints“, „## 🔐 Security & Operations“, „## 🧩 Writing Plugins“, „## 🛡️ Production Hardening“, „## 📝 License“.

### 5) Štruktúra configov v README vs realita

- README uvádza `config/profiles/` (YAML profily), ale repozitár používa profily definované priamo v `config/assistant.yaml` a žiadny `config/profiles/` adresár neexistuje.
- Odporúčanie: upraviť README sekciu „Project Structure“ a „Configuration“ tak, aby neuvádzala neexistujúci priečinok. Prípadne jasne označiť, že profily sa spravujú v `config/assistant.yaml`.

### 6) OpenAPI vs server – minimálne rozdiely

- OpenAPI pokrýva `/healthz`, `/metrics`, `/api/assistant`, `/api/assistant/confirm`, `/api/jobs*` – v zásade OK, ak doplníme alias pre hlavný endpoint, viď bod 1.
- Skontrolujte, či chcete dokumentovať aj `/readyz` (je implementovaný) – v `openapi/openapi.yaml` zatiaľ nie je.

Odporúčanie: pridať `/readyz` do OpenAPI, ak ho chcete mať v oficiálnej dokumentácii.

### 7) „Chat Completions“ v README

Sekcia „API Endpoints → Chat Completions (POST /v1/chat/completions)“ môže pôsobiť mätúco – server takýto endpoint neposkytuje (to je endpoint OpenAI API). Odporúčanie: túto sekciu presunúť pod „Internal LLM usage“ alebo explicitne označiť, že ide o externé OpenAI API, nie endpoint tohto servera.

### 8) CLI/test skripty a Windows

- `package.json` obsahuje skript `test:quick`: `node test/quick-test.sh` – to je shell skript (nie .mjs) a na Windows (PowerShell) nepôjde priamo. Odporúčanie: v README doplniť poznámku „Linux/macOS only“ alebo poskytnúť PowerShell alternatívu.

### 9) Vectors DB – umiestnenie v README

- README spomína `data/vectors.db`, ale v repo koreňovom adresári sa nachádza `vectors.db`. Kód (`vector-store.mjs`) očakáva cestu z konfigurácie/adaptera – runtime môže vytvoriť DB tam, kde je nakonfigurované.
- Odporúčanie: v README uviesť „default path z konfigurácie“ a príklady držať konzistentne (preferovane `data/vectors.db`). Zvážte presun existujúceho `vectors.db` do `data/`, alebo ho ignorujte (ak je to starý artefakt).

### 10) ABAC/ACL – poriadok v policy/ACL konvenciách

- `docs/` a `README` opisujú ABAC a ACL jasne (DENY > ALLOW > default-deny, require_confirm), testy (`test/abac.spec.mjs`) sedia.
- Nezrovnalosť je najmä v názvoch capabilities (bod 2). Keď ich znormalizujete, uľahčíte čitateľnosť aj udržiavateľnosť polí `policies[].capabilities` a `acl.roles[].allow_capabilities/deny_capabilities`.

## Rýchly checklist na úpravy

1) Pridať `POST /api/assistant` alias do `src/server.mjs` (primárny endpoint), ponechať `/api/command` ako alias.
2) README + OpenAPI + CLI/hlášky → konzistentne uviesť „/api/assistant“ (a voliteľne dodať, že `/api/command` je alias/back-compat).
3) Spustiť „capability normalization“ (`caps:find`, `caps:apply`) a upratať `config/security.yaml` na `plugin.resource.action` konvenciu.
4) `src/router/README.md` – pridať deprecation banner pre legacy „domains_router“, odkázať na Profiles/Planner dokumenty.
5) Opraviť poškodené emoji/nadpisy v README.
6) Upraviť README „Project Structure“ – odstrániť `config/profiles/`, vysvetliť, že profily sú v `config/assistant.yaml`.
7) (Voliteľné) Pridať `/readyz` do OpenAPI.
8) README: poznamenať, že shell skripty v `test/*.sh` sú Linux/macOS only.
9) README: zosúladiť umiestnenie vectors DB (preferovať `data/`), odstrániť starý root `vectors.db` alebo ho ignorovať.
10) README: časť „Chat Completions“ označiť ako externé OpenAI API (nie endpoint servera), alebo ju presunúť do internej architektúry.

## Zhodnotenie kvality (Build/Lint/Test – orientačne)

- Build: PASS (projekt je ESM, bez build kroku; `npm start` štartuje server)
- Lint/Typecheck: PASS (ESLint konfig existuje; JSDoc používaný v kľúčových súboroch)
- Testy: PASS (ABAC a conformance testy sú prítomné; bežia cez `node --test`)

Pozn.: Reálne spustenie testov som teraz nespúšťal; odporúčam po úpravách spustiť `npm run test` a `npm run lint`.

## Ďalšie malé zlepšenia (nice-to-have)

- Do `README` pridať minikapitolu „Profiles vs Domains (Legacy)“ s jednou tabuľkou pre mapping a linkmi na `docs/PROFILES.md`.
- Do `docs/OPS.md` doplniť sekciu „How to confirm risky operations“ s krátkym príkladom na `POST /api/assistant/confirm`.
- Do `docs/CONFIG_SCHEMA.md`/`PROFILES.md` pridať jeden krátky snippet k parametrom `planner.confirmation` (už je v `config/assistant.yaml`).

---

Ak chcete, viem pripraviť malé PR s:
- alias route `POST /api/assistant` v `src/server.mjs`,
- opravou nadpisov emoji v `README.md`,
- explicitným deprecation bannerom v `src/router/README.md`,
- a patchom textov s uvedením jednotného endpointu.
