# TTS Custom Replacements - Návod na použitie

## Prehľad zmien

### 1. Slovenská výslovnosť technických skratiek

**Predtým** (anglická výslovnosť):
- WiFi → "vaj-faj" (anglicky)
- SSID → "es-es-ai-dé" (anglicky)

**Teraz** (slovenská výslovnosť):
- WiFi → "vífaj"
- SSID → "esید"
- DHCP → "déhácépé"
- VPN → "vépéen"
- API → "apéi"
- HTTP → "hátétépé"
- HTTPS → "hátétépées"
- SSH → "eséhá"
- DNS → "déenés"
- URL → "úerel"
- IP → "ípé"

### 2. Konfigurovateľné replacements

Teraz môžete definovať vlastné nahradenia v `config/tts.yaml`:

```yaml
ip_mode: "last"
mac_mode: "mute"
ssml: false

replacements:
  OpenWrt: "openvert"
  Raspberry: "raspbéri"
  Default: "defolt"
  Router: "rúter"
  Server: "server"
  Gateway: "gétvej"
```

**Odkaz v `config/assistant.yaml`:**
```yaml
tts: "config/tts.yaml"
```

## Ako to funguje

### Priorita aplikácie:

1. **Custom replacements** (z `config/tts.yaml`)
2. **Predvolené replacements** (z kódu)
3. **Originálny text** (ak nie je nájdené žiadne pravidlo)

### Príklad:

**Konfigurácia:**
```yaml
tts:
  replacements:
    WiFi: "vajfaj"      # Vlastná výslovnosť
    Router: "rúter"     # Nová vlastná skratka
```

**Výsledok:**
- `WiFi` → použije sa `"vajfaj"` (z custom replacements)
- `SSID` → použije sa `"esید"` (z predvolených)
- `Router` → použije sa `"rúter"` (z custom replacements)
- `HTTP` → použije sa `"hátétépé"` (z predvolených)

## Príklady použitia

### Príklad 1: Prispôsobenie pre firmu

```yaml
tts:
  replacements:
    # Názvy produktov
    EdgeRouter: "edžrúter"
    UniFi: "junifaj"
    Synology: "sinolodži"
    
    # Slovenské slová
    Monitoring: "monitoring"
    Backup: "zálohovánie"
```

### Príklad 2: Detské zariadenia

```yaml
tts:
  replacements:
    # Detské mená zariadení
    Eggman: "egmen"
    Galaxy: "galaksia"
    Tablet: "tablet"
```

### Príklad 3: Zmiešané slovensko-anglické prostredie

```yaml
tts:
  replacements:
    # Technické termíny po slovensky
    Firewall: "fajervol"
    Switch: "svič"
    Bridge: "bridž"
    Hub: "hab"
```

## Technické detaily

### Regex matching

- **Case-insensitive**: `WiFi`, `wifi`, `WIFI` → všetky sa nahradia
- **Word boundaries**: `\bWiFi\b` → náhrada len celých slov
- Nenahrádza časti slov: `MyWiFiRouter` → `"MyWiFiRouter"` (nezmenené)

### Escape špeciálne znaky

Ak potrebujete použiť regex špeciálne znaky v pattern, použite jednoduchý text:

```yaml
replacements:
  "192.168": "lokálna sieť"  # Nevhodné - bodky sú regex špeciálne znaky
```

**Riešenie**: Pre IP adresy použite `ip_mode` namiesto replacements.

## Testing

### Test v prehliadači:

1. Otvorte http://192.168.1.195:7777/assistant/
2. Zapnite TTS (🔊 prepínač)
3. Zadajte: "Aké je WiFi heslo?"
4. Počúvajte: "vífaj" (slovenská výslovnosť)

### Test cez API:

```bash
curl -X POST http://192.168.1.195:7777/assistant/api/command \
  -H "Content-Type: application/json" \
  -d '{"input":"zobraz WiFi nastavenia"}' | jq '.tts'
```

**Očakávaný výstup:**
```
"zobraz vífaj nastavenia"
```

## Aktualizácia za behu

**Zmeny v `config/tts.yaml` vyžadujú reštart servera:**

```bash
ssh pi@192.168.1.195 "bash /home/pi/assistant-gateway/restart-server.sh"
```

## Performance

- **Overhead**: ~5-10ms pre krátke texty
- **Caching**: Zatiaľ nie je implementovaný
- **Optimalizácia**: Replacements sa aplikujú len na text s technickým obsahom

## Changelog

### v0.2.0 (2025-10-30)

- ✅ Slovenská výslovnosť technických skratiek
- ✅ Konfigurovateľné custom replacements
- ✅ Priorita: custom → defaults → original
- ✅ Case-insensitive matching
- ✅ Word boundary support

### Budúce vylepšenia

- [ ] Regex patterns v custom replacements
- [ ] Per-profile replacements (iné pre smarthome vs intranet)
- [ ] Caching spracovaných textov
- [ ] UI editor pre replacements (bez reštartu)

## Súvisiace súbory

- **Implementácia:** `src/core/tts/audioHints.mjs`
- **Server integrácia:** `src/server.mjs`
- **Konfigurácia:** `config/tts.yaml`
- **Odkaz na config:** `config/assistant.yaml` (riadok `tts: "config/tts.yaml"`)
- **Dokumentácia:** `docs/TTS_AUDIO_HINTS.md`

## Commit

**ca7aea5** - feat(tts): Slovak pronunciation + configurable replacements
