# 📋 Notes CLI Viewer - Používateľská Dokumentácia

## 🎯 Účel

CLI nástroj na zobrazenie všetkých uložených poznámok v domain-aware Notes systéme. Umožňuje prezerať poznámky organizované podľa domén a kategórií.

## 🚀 Použitie

### Základné Príkazy

```bash
# Zobraz všetky poznámky zo všetkých domén
node src/cli/show-all-notes.mjs

# Zobraz poznámky len z konkrétnej domény 
node src/cli/show-all-notes.mjs smarthome
node src/cli/show-all-notes.mjs kidsweb
node src/cli/show-all-notes.mjs network

# Zobraz help
node src/cli/show-all-notes.mjs --help
```

### Pomocné Skripty

```bash
# Shell wrapper (na Raspberry Pi)
/home/pi/assistant-gateway/show-notes.sh
/home/pi/assistant-gateway/show-notes.sh kidsweb
/home/pi/assistant-gateway/show-notes.sh --help
```

## 📊 Výstup

CLI nástroj zobrazuje poznámky hierarchicky organizované:

### Štruktúra Výstupu

```
🔍 DOMAIN-AWARE NOTES OVERVIEW
════════════════════════════════════════════════════════════

🏠 ===== DOMAIN: [DOMAIN_NAME] =====

📋 Instance: [INSTANCE_ID]
──────────────────────────────────────────────────
📊 Total notes: [COUNT]

📂 Category: [CATEGORY_NAME] ([COUNT] notes)
   ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
   1. Key: [NOTE_KEY]
      Preview: [CONTENT_PREVIEW]
      Tags: [TAG_LIST]
      Updated: [TIMESTAMP]
```

### Kategorizácia Poznámok

1. **Semantic Categories** - `automation.schedule`, `network.qos`, atď.
2. **Domain Categories** - `domain.smarthome`, `domain.kidsweb`
3. **Tag Categories** - `tag.notes`, `tag.user`
4. **Uncategorized** - poznámky bez tagov

## 🏗️ Architektúra

### Domain-Aware Organizácia

Každá doména môže mať viacero Notes inštancií:
- `smarthome` → `smarthome_notes`, `global_notes`
- `kidsweb` → `kidsweb_notes`, `global_notes`  
- `network` → `global_notes`

### Multi-Domain Storage

Tá istá poznámka môže byť uložená v rôznych doménach s rôznymi kategorizáciami:
- `automation.wifi_schedule` v `smarthome_notes` → `smarthome,openhab`
- `automation.wifi_schedule` v `kidsweb_notes` → `kidsweb,network`

## 💡 Praktické Príklady

### Zobrazenie Všetkých Poznámok
```bash
node src/cli/show-all-notes.mjs
```
Ukáže kompletný prehľad všetkých domén a ich poznámok.

### Filtrovanie Podľa Domény
```bash
node src/cli/show-all-notes.mjs smarthome
```
Ukáže len poznámky z SmartHome domény (z inštancií `smarthome_notes` a `global_notes`).

### Rýchly Prehľad na Serveri
```bash
ssh pi@192.168.1.195 "/home/pi/assistant-gateway/show-notes.sh"
```
Vzdialene na Raspberry Pi zobrazí všetky poznámky.

## ⚙️ Konfigurácia

Nástroj číta konfiguráciu z `assistant.config.yaml`:
- Používa `domains` sekciu na identifikáciu aktívnych domén
- Pre každú doménu načíta `knowledge.notes_instances`
- Pristupuje k príslušným plugin inštanciám z `plugins` sekcie

## 🔧 Technické Detaily

### Implementácia
- **Súbor:** `src/cli/show-all-notes.mjs`
- **Závislosť:** `src/plugins/notes-adapter.mjs`
- **Operácia:** používa `notes_dump` pre získanie poznámok

### Formátovanie
- **Dátum:** Slovenský formát `DD. MM. YYYY HH:MM:SS`
- **Preview:** Max 80 znakov s `...` truncation
- **Kategórie:** Inteligentné rozpoznávanie semantic/domain/tag kategórií

## 🚦 Štatusové Kódy

- `0` - Úspech
- `1` - Chyba (nesprávna konfigurácia, nedostupné inštancie, atď.)

## 📝 Poznámky

- Nástroj zobrazuje max 5 poznámok na kategóriu (s informáciou o počte skrytých)
- Pri filtróvaní domény sa stále môžu zobraziť poznámky z `global_notes`
- Timestamp je v Unix formáte a konvertuje sa do lokálneho času