# Overlay Profiles Guide

## Čo sú Overlay Profiles?

**Overlay profiles** sú kontextové vrstvy, ktoré sa dynamicky aktivujú na základe kľúčových slov alebo regex vzoriek v užívateľskom vstupe. Poskytujú špecializované inštrukcie pre LLM bez zmeny primárneho profilu.

### Hlavné vlastnosti

- ✅ **Auto-activation**: Automaticky sa aktivujú pri detekcii kľúčových slov
- ✅ **TTL (Time-to-Live)**: Automaticky expirujú po N sekundách (default: 15 min)
- ✅ **End keywords**: Deaktivácia pomocou špecifických fráz
- ✅ **Scope**: `task` (krátkodobý) alebo `session` (celá session)
- ✅ **Priority**: Overlay prompt fragmenty majú prednosť pred primary/global
- ✅ **Tag boost**: Adaptery s overlay tags dostanú +0.2 scoring boost

## Konfigurácia

### Základný príklad

```yaml
# config/assistant.yaml

profiles:
  # Standard profile (type=standard je default)
  - id: "intranet"
    name: "Network & Firewall Management"
    prefer_tags: ["intranet", "router", "network"]
    prompt_fragments: ["prompts/profiles/intranet.md"]
    fallback_profile: "global"
  
  # Overlay profile (type=overlay)
  - id: "wifi-troubleshooting"
    type: "overlay"
    name: "WiFi Troubleshooting Assistant"
    prefer_tags: ["wifi", "router", "intranet"]
    prompt_fragments: ["prompts/overlays/wifi-troubleshooting.md"]
    overlay:
      scope: "session"         # "task" | "session"
      ttl_seconds: 900         # auto-expire in 15 min
      aliases: ["wifi help", "wifi pomoc"]
      auto_activate:
        - keywords: ["wifi", "heslo", "zmena wifi", "ssid"]
        - regex: "(?i)wifi|wi[- ]?fi|heslo.*wifi"
      end_keywords: ["koniec wifi", "hotovo wifi", "wifi done"]
```

### Overlay konfiguračné polia

| Pole | Typ | Popis |
|------|-----|-------|
| `type` | `string` | `"overlay"` (povinné pre overlay profiles) |
| `overlay.scope` | `string` | `"task"` alebo `"session"` (default: `session`) |
| `overlay.ttl_seconds` | `number` | TTL v sekundách (60-86400, default: 900 = 15 min) |
| `overlay.aliases` | `array<string>` | Alternatívne názvy pre activation commands |
| `overlay.auto_activate` | `array<object>` | Auto-activation pravidlá (keywords/regex) |
| `overlay.end_keywords` | `array<string>` | Keywords pre deactivation |

### Auto-activation pravidlá

```yaml
auto_activate:
  # Keywords rule (any keyword matched → activate)
  - keywords: ["wifi", "heslo", "ssid", "wi-fi"]
  
  # Regex rule (case-insensitive by default)
  - regex: "(?i)wifi|wi[- ]?fi|heslo.*wifi"
  
  # Multiple rules (any rule matched → activate)
  - keywords: ["zmena", "nastavenie"]
    regex: "(?i)zmena.*wifi|nastavenie.*wifi"
```

## Profile Stack s Overlays

```javascript
profileStack = {
  overlays: [
    { id: "wifi-troubleshooting", _ttlRemaining: 720 }  // 12 min left
  ],
  primary: { id: "intranet", prefer_tags: ["intranet", "router"] },
  global: { id: "global", prefer_tags: ["global", "notes"] }
}
```

### Prompt Assembly Order

1. **Overlay fragments** (highest priority)
   - `<!-- OVERLAY: wifi-troubleshooting -->`
   - Content from `prompts/overlays/wifi-troubleshooting.md`
2. **Primary profile fragments**
   - `<!-- PRIMARY: intranet -->`
   - Content from `prompts/profiles/intranet.md`
3. **Global profile fragments**
   - `<!-- GLOBAL -->`
   - Content from `prompts/profiles/global.md`
4. **Instance-specific fragments**
   - Content from `prompts/instances/kidsweb.md`

**Dedupe:** System automaticky odstraňuje duplicate fragments (podľa cesty a prvého heading).

### Tag Affinity Weights

Pri scoringu kandidátov sa tags z overlay profiles váhujú najvyššie:

| Layer | Weight | Príklad |
|-------|--------|---------|
| Overlay tags | 1.0 | `["wifi", "router"]` |
| Primary tags | 0.6 | `["intranet", "network"]` |
| Global tags | 0.3 | `["global", "notes"]` |

**Overlay boost:** Adaptery, ktoré majú aspoň jeden tag z aktívneho overlay, dostanú **+0.2** boost k final score.

## Natural Language Commands

Používatelia môžu manuálne ovládať overlays pomocou príkazov:

### Príkazy

```bash
overlay help          # Show help message
overlay list          # List active overlays with TTL
overlay on <id>       # Manually activate overlay
overlay off <id>      # Manually deactivate overlay
overlay clear         # Clear all active overlays
```

### Príklady použitia

**Manuálna aktivácia:**
```
User: overlay on wifi help
Assistant: ✅ Overlay profil "wifi-troubleshooting" aktivovaný.
```

**Zoznam aktívnych:**
```
User: overlay list
Assistant: 
**Aktívne overlay profily:**
- **wifi-troubleshooting** (zostáva: 720s)
```

**Manuálna deaktivácia:**
```
User: overlay off wifi help
Assistant: ✅ Overlay profil "wifi-troubleshooting" deaktivovaný.
```

**Vyčistenie všetkých:**
```
User: overlay clear
Assistant: ✅ Vymazaných 1 overlay profilov.
```

## Workflow Príklady

### Scenár 1: Auto-activation pomocou keywords

```
User: zmena wifi hesla
→ Planner detects keywords: ["wifi", "hesla"]
→ resolveOverlayStack() activates "wifi-troubleshooting"
→ Overlay prompt added to profile stack
→ LLM receives specialized WiFi troubleshooting instructions