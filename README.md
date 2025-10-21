# Assistant Gateway

Jednoduchý **domáci AI asistent** (Node.js) s jednotným REST rozhraním, ktorý:
- prijíma prirodzené dopyty,
- cez **OpenAI Chat Completions + tool calling** rozhodne, _čo_ treba spraviť,
- zavolá príslušný **plugin** (OpenWrt, openHAB, …) definovaný v **doménach**,
- spojí výsledky do prehľadnej odpovede a vráti ich web klientovi (PWA).

> Bez Assistants ID – ide priamo cez **chat.completions** s jedným generickým nástrojom `call_tool`.

---

## ✨ Hlavné vlastnosti

- **Domény** (napr. `smarthome`, `kidsweb`) definujú, _čo_ riešia a **ktoré pluginy** smú používať.
- **Pluginy** (napr. `openhab`, `openwrt`, `notes`) poskytujú **operácie**: `get`/`set`/`query`.
- **Router domén** vie multi-cieľ: „aká je teplota **doma** a **na chate**?“ → rozdelí na dve inštancie.
- **Notes** (SQLite) – znalostná DB: globálne aj per-doména (napr. mapovanie „obyvačka → Living_Temp“).
- **Vektorová semantika** (OpenAI embeddings) – lexikón pre mapovanie prirodzených fráz na Item/operáciu.
- **Jednoduchý web klient** (`/assistant/`) – prompt, TTS, hlasový vstup (ak browser podporuje).

---

## 🧱 Architektúra

```

src/
server.mjs                   # HTTP server + Chat Completions flow
core/
loader.mjs                 # načítanie YAML konfigurácií
prompt/prompt-builder.mjs  # skladba system promptu (len linky) + tool schema
exec/dispatcher.mjs        # dispatch call_tool -> správny plugin
router/
domain-router.mjs        # výber domény/instancie (multi-target podpora)
instance-router.mjs
plugins/
notes-adapter.mjs          # SQLite notes
openwrt-adapter.mjs        # OpenWrt cez SSH
openhab-adapter.mjs        # openHAB REST
public/
index.html app.js boot.js    # PWA klient
config/
assistant.config.yaml        # hlavná konfigurácia servera
plugins.d/                   # definície pluginov (schémy ops)
prompts/                     # doménové inštrukcie (MD) – linkované do system promptu
instances/
notes/…                      # inštancie Notes (DB DSN)
openwrt/…                    # inštancie OpenWrt (SSH + príkazy)
openhab/…                    # inštancie openHAB (BASE_URL, TOKEN, lexicon)
vecdb/
index.json                   # vygenerované embeddingy pre semantiku
scripts/
check-deps.mjs               # kontrola Node/env
run.mjs                      # štart servera
src/cli/
build-index.mjs              # tvorba vecdb/index.json cez OpenAI embeddings

````

---

## 🔧 Požiadavky

- **Node.js 18+**
- **OpenAI API key**
- (voliteľne) prístup k OpenWrt (OpenSSH) a openHAB (REST token)

---

## 🚀 Rýchly štart

```bash
# 1) klon + závislosti
git clone https://github.com/<tvoje-username>/assistant-gateway.git
cd assistant-gateway
cp .env.example .env
# vyplň hodnoty v .env (viď nižšie)

npm i
npm start
# Server beží: http://localhost:7777
# Klient:       http://<IP>:7777/assistant/
````

> **Poznámka k `models/` adresáru:**  
> Pri prvom spustení sa ML modely (napr. `all-MiniLM-L6-v2` pre lokálne embeddings) **automaticky stiahnu** z HuggingFace Hub cez `@xenova/transformers` knižnicu. Adresár `models/` slúži ako cache a **nie je súčasťou Git repozitára** (je v `.gitignore`).

> Pozn.: `postinstall` kontroluje env (strict). Ak inštalácia padne na chýbajúcom `OPENAI_API_KEY`, doplň ho do `.env` a spusti `npm i` znova.

---

## 🔑 `.env` premenné

```ini
# OpenAI
OPENAI_API_KEY=sk-...               # povinné
OPENAI_MODEL=gpt-4o-mini            # default
EMBED_MODEL=text-embedding-3-small  # pre vecdb/build-index

# openHAB (príklady dvoch inštancií)
OPENHAB_HOME_TOKEN=oh_home_REPLACE
OPENHAB_HOME_BASE_URL=http://192.168.x.x:8080

OPENHAB_CABIN_TOKEN=oh_cabin_REPLACE
OPENHAB_CABIN_BASE_URL=http://10.10.x.x:8080

# OpenWrt
OPENWRT_HOST=192.168.1.233
OPENWRT_KEY=instances/openwrt/owrt_main/ssh_key   # private key pre SSH (ED25519)

# Server
PORT=7777
```

---

## ⚙️ Konfigurácia (YAML)

### `config/assistant.config.yaml` (hlavný súbor)

* zapína/vypína domény, pripája inštancie, dáva linky na inštrukcie:

```yaml
server:
  rate_limit_per_min: 120
  cors_allow_origins: []
  trust_proxy: true
  temperature: 0.2

domains:
  - name: smarthome
    enabled: true
    instructions_file: "config/prompts/domains/smarthome.md"
    plugins: ["openhab", "notes"]
    instances:
      - ref: oh_home
      - ref: oh_cabin
    notes:
      - ref: smarthome_notes
    semantic:
      enabled: true
      index_file: "vecdb/index.json"

  - name: kidsweb
    enabled: true
    instructions_file: "config/prompts/domains/kidsweb.md"
    plugins: ["openwrt", "notes"]
    instances:
      - ref: owrt_main
    notes:
      - ref: kidsweb_notes
    semantic:
      enabled: true
      index_file: "vecdb/index.json"
```

### Pluginy (schémy operácií)

`config/plugins.d/openwrt.yaml`, `config/plugins.d/personal-notes.yaml`, `config/plugins.d/openhab.yaml` – definujú názvy nástrojov (capabilities) a ich parametre (get/set). Dispatcher z tohto generuje zoznam názvov, ktoré smie LLM volať cez `call_tool`.

### Inštancie

* **openHAB**: `instances/openhab/oh_home/config.yaml` + `instructions.md` + `lexicon.yaml`
* **OpenWrt**: `instances/openwrt/owrt_main/config.yaml` + `instructions.md` + `ssh.mjs` (helper)
* **Notes**: `instances/notes/*/config.yaml` (DSN pre SQLite, tabuľka, stĺpce)

---

## 🧠 Prompt & Semantika

* **System prompt** používa len **linky** na MD súbory (žiadne embedované romány).
* **Doména** môže mať vlastné inštrukcie (napr. `config/prompts/domains/smarthome.md`) a agreguje aj **instrukcie pluginov**, ktoré používa.
* **Semantika**: `npm run build-index` vygeneruje `vecdb/index.json` (embeddingy lexikónu).
  Otázka „aká je teplota v obývačke doma a na chate?“ → router vyberie doménu `smarthome`, rozdelí na **oh_home** a **oh_cabin**, pre každú nájde z `lexicon.yaml` správne Items a zavolá `get`.

---

## 🌐 Web klient

* statické súbory pod `/assistant/`:

  * `index.html` – UI
  * `app.js` – volá `/assistant/api/command`
  * `boot.js` – registrácia SW len v „secure contexte“

> Ak ideš cez **HTTP** v LAN, CSP je už nastavené, aby to fungovalo (helmet má vypnuté COOP/COEP a uvoľnené zdroje pre `cdn.jsdelivr.net`).

---

## 🔌 API

### `POST /assistant/api/command`

```jsonc
{ "input": "aká je teplota v obývačke doma a na chate?" }
```

**Odpoveď**

```jsonc
{
  "status": "completed",
  "reply": "Obývačka (dom): 22.1 °C\nObývačka (chata): 19.8 °C",
  "tools": [
    { "id":"...", "name":"hab_get_item", "out": { "ok":true, "value": 22.1 } },
    { "id":"...", "name":"hab_get_item", "out": { "ok":true, "value": 19.8 } }
  ]
}
```

---

## 🔐 OpenWrt – SSH kľúče (OpenSSH)

Na routri maj **iba OpenSSH** na porte 22.

```sh
# na RPi:
ssh-keygen -t ed25519 -f instances/openwrt/owrt_main/ssh_key -N ""

# na routri (jednorazovo s heslom):
ssh root@192.168.1.233 'mkdir -p /root/.ssh && chmod 700 /root/.ssh'
ssh root@192.168.1.233 'touch /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys'
ssh root@192.168.1.233 'cat >> /root/.ssh/authorized_keys' < instances/openwrt/owrt_main/ssh_key.pub

# test:
ssh -i instances/openwrt/owrt_main/ssh_key \
  -o IdentitiesOnly=yes -o PreferredAuthentications=publickey -o PasswordAuthentication=no \
  root@192.168.1.233 'echo OK'
```

> Ak si mal Dropbear: vypni ho (`uci set dropbear.main.enable='0'; uci commit;`), používaj len `sshd`.

---

## 🏠 openHAB – REST

* `OPENHAB_*_BASE_URL` napr. `http://192.168.x.x:8080`
* `OPENHAB_*_TOKEN` – personal API token.
* Test:

```bash
curl -H "Authorization: Bearer $OPENHAB_HOME_TOKEN" \
     "$OPENHAB_HOME_BASE_URL/rest/items/Living_Temperature"
```

Lexikón (`instances/openhab/oh_home/lexicon.yaml`) mapuje miestnosti a synonyma na Items.

---

## 🧩 Pridanie domény / pluginu

1. **Plugin**: pridaj YAML do `config/plugins.d/` (mená nástrojov, parametre, get/set).
2. **Inštancia** pluginu: `instances/<plugin>/<instance>/config.yaml` (+ prípadné inštrukcie/lexikón).
3. **Doména**: zapíš do `assistant.config.yaml` – `enabled: true`, `plugins`, `instances`, `notes`, `instructions_file`.
4. `npm run build-index` (ak si menil lexikón).
5. `npm start`.

---

## 🧪 Multi-target dotazy

Router vie rozdeliť dopyt medzi viac inštancií tej istej domény:

* „aká je teplota v obývačke **doma** a **na chate**?“
  → doména `smarthome` → inštancie `oh_home` + `oh_cabin` → dve volania `hab_get_item`.

---

## 🛡️ Bezpečnosť

* `.gitignore` blokuje `.env`, databázy a SSH kľúče.
* **OpenSSH** – odporúčame vypnúť heslá (`PasswordAuthentication no`) po úspešnom nastavení kľúčov.
* Server beží len v LAN; pre verejný prístup použi reverzný proxy (Nginx + TLS).

---

## 🧰 Troubleshooting

* **Missing env / install padá**: doplň `.env` alebo odstráň `--strict` z `postinstall`.
* **„Cannot open database because the directory does not exist“**: skontroluj DSN v notes inštancii. Naša `notes-adapter.mjs` mkdir-uje pre `file:./…`, no ak máš absolútnu cestu mimo projektu, vytvor adresár ručne.
* **HTTPS/CSP problémy v prehliadači**: používaj `http://` v LAN, helmet má vypnuté COOP/COEP; ak ideš cez HTTPS, dodrž „trustworthy origin“ (certifikát).
* **SSH občas „Connection refused“**: uisti sa, že beží iba `sshd` (nie Dropbear), neprebieha reštart; `ss -lntp | grep :22`.

---

## 🐳 (Voliteľné) Docker

*(ak chceš Docker, pridáme `Dockerfile` a `docker-compose.yml`; momentálne beží ako `node` appka.)*

---

## 📦 Skripty

```jsonc
"scripts": {
  "start": "node scripts/run.mjs",
  "check-deps": "node scripts/check-deps.mjs",
  "postinstall": "node scripts/check-deps.mjs --strict",
  "build-index": "node src/cli/build-index.mjs"
}
```

---

## ⬆️ GitHub push

```bash
git add -A
git commit -m "Domains+plugins, router, configs, UI"
git pull --rebase origin main
git push -u origin main
```

Ak ťa pýta heslo, vlož **Personal Access Token** (PAT). Alebo použi `gh auth login`.

---

## Licencia

MIT (alebo uprav podľa potreby).

```

::contentReference[oaicite:0]{index=0}
