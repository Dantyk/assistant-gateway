# TTS Audio Hints

## Prehľad

**TTS Audio Hints** je automatický systém optimalizácie textu pre hlasový výstup (Text-to-Speech). Server detekuje technický obsah a upravuje ho pre lepšiu čitateľnosť pri syntéze reči.

## Motivácia

Bežné TTS enginy (vrátane Web Speech API) majú problémy s technickými detailmi:
- **IP adresy**: Čítajú `192.168.40.188` ako "sto deväťdesiatdva bodka sto šesťdesiatosem bodka štyridsa bodka sto osemdesiatosem" (zložité a zdĺhavé)
- **MAC adresy**: Čítajú `e2:01:11:77:c5:78` ako "e dva dvojbodka nula jedna..." (nezmyselné pre poslucháča)
- **Markdown**: Čítajú `**bold**` vrátane hviezd a iných značiek

## Riešenie

Server automaticky vytvára **2 verzie odpovede**:
1. **`reply`** - Originálny text s formátovaním (pre zobrazenie)
2. **`tts`** - Optimalizovaná verzia (pre hlasový výstup)

## Funkcie

### 1. IP adresy

**Režimy** (`tts.ip_mode`):

- **`"last"`** (default) - Číta iba posledný oktet
  ```
  Originál: "IP: 192.168.40.188"
  TTS:      "IP: koncovka 188"
  ```

- **`"full"`** - Číta celú IP adresu (bez zmeny)
  ```
  Originál: "IP: 192.168.40.188"
  TTS:      "IP: 192.168.40.188"
  ```

- **`"mute"`** - Nahradí textom
  ```
  Originál: "IP: 192.168.40.188"
  TTS:      "IP: IP adresa"
  ```

### 2. MAC adresy

**Režimy** (`tts.mac_mode`):

- **`"mute"`** (default) - Úplne odstráni
  ```
  Originál: "MAC: e2:01:11:77:c5:78"
  TTS:      ""  (odstránené)
  ```

- **`"hint"`** - Číta iba posledné 2 bajty
  ```
  Originál: "MAC: e2:01:11:77:c5:78"
  TTS:      "MAC c5-78"
  ```

### 3. Markdown formátovanie

Automaticky odstránené:
- Bold: `**text**` → `text`
- Italic: `*text*` → `text`
- Code: `` `code` `` → `code`
- Links: `[text](url)` → `text`
- Headings: `### Nadpis` → `Nadpis`

### 4. Technické skratky

Foneticky upravené pre slovenčinu:
- `WiFi` → `vaj-faj`
- `SSID` → `es-es-ai-dé`
- `DHCP` → `dé-há-cé-pé`
- `VPN` → `vé-pé-en`
- `API` → `a-pé-i`
- `HTTP` → `há-té-té-pé`
- `SSH` → `es-es-há`

## Konfigurácia

### `config/assistant.yaml`

```yaml
# TTS konfigurácia je v samostatnom súbore
tts: "config/tts.yaml"
```

### `config/tts.yaml`

```yaml
ip_mode: "last"   # "last" | "full" | "mute"
mac_mode: "mute"  # "mute" | "hint"
ssml: false       # SSML značky (pokročilé, Web Speech API nepodporuje)
replacements: {}  # Vlastné nahradenia (pozri docs/TTS_CUSTOM_REPLACEMENTS.md)
```

### Predvolené hodnoty

```javascript
{
  ip_mode: 'last',
  mac_mode: 'mute',
  ssml: false
}
```

## API Response

Server vracia oba texty:

```json
{
  "status": "completed",
  "reply": "**Eggman**\n- IP: 192.168.40.188\n- MAC: e2:01:11:77:c5:78",
  "tts": "Eggman - IP: koncovka 188"
}
```

**Polia:**
- `reply` - Originálny text s Markdown formátovaním
- `tts` - Optimalizovaná verzia pre TTS engine

## Integrácia v klientovi

### JavaScript (Web Speech API)

```javascript
// Fetch odpoveď
const response = await fetch('/assistant/api/command', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ input: userQuery })
});

const data = await response.json();

// Zobraz originál
document.getElementById('output').innerHTML = marked.parse(data.reply);

// Prečítaj TTS verziu
if (data.tts && ttsEnabled) {
  const utterance = new SpeechSynthesisUtterance(data.tts);
  utterance.lang = 'sk-SK';
  speechSynthesis.speak(utterance);
}
```

### Fallback

Ak `data.tts` nie je k dispozícii (starší server), použite `data.reply`:

```javascript
const textToSpeak = data.tts || data.reply;
```

## Implementácia

### Modul: `src/core/tts/audioHints.mjs`

**Export:**
- `audioHints(text, options)` - Hlavná transformačná funkcia
- `hasTechnicalContent(text)` - Detekcia technického obsahu

**Použitie v `src/server.mjs`:**

```javascript
import { audioHints, hasTechnicalContent } from './core/tts/audioHints.mjs';

// Po orchestrate()
const reply = await orchestrate(input, req);
const ttsConfig = cfg?.tts || {};
let ttsReply = reply;

if (reply && hasTechnicalContent(reply)) {
  ttsReply = audioHints(reply, {
    ipMode: ttsConfig.ip_mode || 'last',
    macMode: ttsConfig.mac_mode || 'mute',
    useSSML: ttsConfig.ssml || false
  });
}

return res.json({ 
  status: 'completed', 
  reply,
  tts: ttsReply
});
```

## Príklady

### Príklad 1: Zoznam zariadení

**User input:**
```
Zoznam aktívnych zariadení v detskej sieti
```

**Server response:**
```json
{
  "reply": "**Aktívne zariadenia:**\n\n1. **Eggman**\n   - IP: 192.168.40.188\n   - MAC: e2:01:11:77:c5:78\n\n2. **Galaxy-A21s**\n   - IP: 192.168.40.139\n   - MAC: 02:e2:2d:22:be:ce",
  
  "tts": "Aktívne zariadenia: 1. Eggman - IP: koncovka 188 2. Galaxy-A21s - IP: koncovka 139"
}
```

**TTS prečíta:**
> "Aktívne zariadenia: jedna. Eggman - IP: koncovka sto osemdesiatosem. dva. Galaxy-A21s - IP: koncovka sto tridsaťdeväť."

### Príklad 2: WiFi konfigurácia

**User input:**
```
Aké je WiFi heslo?
```

**Server response:**
```json
{
  "reply": "**SSID:** MojaSiet\n**Heslo:** TajneHeslo123",
  "tts": "es-es-ai-dé: MojaSiet Heslo: TajneHeslo123"
}
```

### Príklad 3: Bez technického obsahu

**User input:**
```
Aké je počasie?
```

**Server response:**
```json
{
  "reply": "Vonku je 22°C, slnečno.",
  "tts": "Vonku je 22°C, slnečno."
}
```

**Poznámka:** Ak text neobsahuje technický obsah (IP, MAC), `reply` a `tts` sú identické.

## Logovanie

Server loguje, či bola TTS transformácia aplikovaná:

```
[2025-10-30T09:57:20.873Z] ℹ️  INFO: Request completed {
  "path": "/assistant/api/command",
  "method": "POST",
  "actor": "lubo",
  "status": 200,
  "duration_ms": 9850,
  "reply_length": 253,
  "tts_applied": true
}
```

**`tts_applied: true`** - TTS transformácia prebehla  
**`tts_applied: false`** - Text neobsahoval technický obsah

## Rozšírenie

### Pridanie nových pravidiel

Upravte `src/core/tts/audioHints.mjs`:

```javascript
// Pridaj vlastné čistenie
result = result.replace(/\[TODO\]/g, ''); // Odstráň TODO značky

// Pridaj vlastné fonetické úpravy
result = result.replace(/\bNAS\b/g, 'en-a-es');
```

### Pridanie nových režimov

```javascript
if (ipMode === 'subnet') {
  // Prečítaj iba subnet (napr. 192.168.40.x)
  result = result.replace(
    /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g,
    (match, o1, o2, o3, o4) => `${o1}.${o2}.${o3}.x`
  );
}
```

## Obmedzenia

1. **Web Speech API nepodporuje SSML** - `ssml: true` je ignorované
2. **Slovenská TTS kvalita** - Závisí od OS a prehliadača
3. **Regex limitácie** - Zložité formáty môžu byť problematické
4. **Performance** - Každý request spustí detekciu a transformáciu

## Budúce vylepšenia

- [ ] Podpora pre ďalšie technické formáty (UUIDs, timestamps, ...)
- [ ] Konfigurovateľné custom regex pravidlá cez YAML
- [ ] A/B testing rôznych TTS stratégií
- [ ] Caching už spracovaných textov
- [ ] Podpora pre viac jazykov

## Súvisiace súbory

- **Implementácia:** `src/core/tts/audioHints.mjs`
- **Server integrácia:** `src/server.mjs` (riadky ~695-710)
- **Klient:** `public/app.js` (riadok ~175)
- **Konfigurácia:** `config/tts.yaml` (hlavný TTS config)
- **Odkaz na config:** `config/assistant.yaml` (riadok `tts: "config/tts.yaml"`)
- **Dokumentácia:** `docs/TTS_AUDIO_HINTS.md` (tento súbor)

## Licencia

MIT - Súčasť projektu Assistant Gateway
