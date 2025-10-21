# Fix Summary - Plugin Type Resolution

## Dátum: 2025-10-21

## Problém
AI nesprávne volalo `plugin="openwrt"` namiesto `plugin="kidsweb"` pre kidsweb inštanciu, čo spôsobilo chybu:
```
ERROR - plugin mismatch: expected kidsweb, got openwrt
```

## Príčina
`prompt-builder.mjs` čítal pevne zakódovaný `instructions.md`, ktorý už neexistoval po premenovaní na `{instance_id}.md`. AI teda nedostávalo správne inštrukcie s **Plugin Info** sekciou.

## Opravy

### 1. Opravený prompt-builder.mjs (KRITICKÉ)
**Súbor:** `src/core/prompt/prompt-builder.mjs`

**PRED:**
```javascript
const instrFile = path.join(cfgPath, 'instructions.md'); // hardcoded!
```

**PO:**
```javascript
// Read instance config to get instructions_file path
const configPath = path.join(cfgPath, 'config.yaml');
let instrFile = path.join(cfgPath, 'instructions.md'); // fallback

try {
  const configText = fs.readFileSync(configPath, 'utf8');
  const instCfg = YAML.parse(configText);
  if (instCfg?.instructions_file) {
    instrFile = path.join(cfgPath, instCfg.instructions_file);
  }
} catch (e) {
  // If config.yaml doesn't exist, use fallback
}
```

**Výsledok:** Prompt builder teraz dynamicky číta `instructions_file` z `config.yaml` namiesto hardcoded `instructions.md`.

### 2. Doplnené mapovanie prirodzeného jazyka
**Súbor:** `instances/openwrt/kidsweb/kidsweb.md`

Pridané mapovanie pre generické OpenWrt operácie:
```markdown
### Generické OpenWrt operácie (delegované na openwrt-adapter)
- "aktualizuj balíky", "aktualizuj zoznam balíkov", "opkg update" → `opkg_update`
- "nainštaluj [balík]" → `opkg_install` (vyžaduje potvrdenie!)
- "zoznam balíkov" → `opkg_list`
- "systémové info" → `system_info`
- "konfigurácia [sekcia]" → `uci_show`
- "nastav [parameter]" → `uci_set` (vyžaduje potvrdenie!)
```

**Výsledok:** AI teraz vie, že môže použiť generické OpenWrt operácie cez kidsweb adapter (delegácia).

### 3. Aktualizované Copilot instrukcie
**Súbor:** `.github/copilot-instructions.md`

Pridaná CRITICAL poznámka:
```markdown
**CRITICAL:** `prompt-builder.mjs` reads `instructions_file` from `config.yaml`, NOT hardcoded `instructions.md`.
- If you rename instruction files, update `instructions_file` in config.yaml
- Prompt builder will fallback to `instructions.md` if config is missing
```

## Test výsledkov

### PRED opravou:
```
🔧 [TOOL CALLS] AI made 2 tool call(s):
  📞 call_tool(plugin="openwrt", instance="kidsweb", op="update_packages", args={})
  ❌ Result: ERROR - plugin mismatch: expected kidsweb, got openwrt
```

### PO oprave:
```
🔧 [TOOL CALLS] AI made 3 tool call(s):
  📞 call_tool(plugin="kidsweb", instance="kidsweb", op="net_list", args={})
  ✅ Result: OK
  📞 call_tool(plugin="kidsweb", instance="kidsweb", op="quota_status", args={})
  ✅ Result: OK
  📞 call_tool(plugin="kidsweb", instance="kidsweb", op="web_status", args={})
  ✅ Result: OK
```

✅ AI teraz **správne používa** `plugin="kidsweb"`!

## Architektúra delegácie

```
User: "aktualizuj zoznam balíkov - kidsweb"
         ↓
AI → call_tool(plugin="kidsweb", instance="kidsweb", op="opkg_update")
         ↓
kidsweb-adapter.mjs
         ├─→ Nie je kidsweb-špecifická operácia (kids_*, quota_*, web_*, net_*)
         └─→ Deleguj na openwrt-adapter.mjs
                   ↓
              openwrt-adapter.mjs vykoná opkg_update cez SSH
```

## Kľúčové poznatky

1. **Plugin Info sekcia je kritická** - Musí byť v každom `{instance_id}.md` súbore
2. **Prompt builder musí byť dynamický** - Nečítať hardcoded názvy súborov
3. **Mapovanie prirodzeného jazyka** - Pomáha AI pochopiť delegované operácie
4. **Konvencia pomenovávania** - `{instance_id}.md` je jasnejšie než `instructions.md`

## Ďalšie kroky

1. ✅ Opravený prompt-builder
2. ✅ Aktualizované kidsweb.md inštrukcie
3. ✅ Aktualizované Copilot instrukcie
4. ⏳ Otestovať skutočné volanie `opkg_update` na routeri
5. ⏳ Overiť všetky delegované operácie (uci_set, opkg_install, atď.)

## Súvisiace súbory

- `src/core/prompt/prompt-builder.mjs` - Opravený dynamický loader
- `instances/openwrt/kidsweb/kidsweb.md` - Doplnené mapovanie
- `instances/openwrt/kidsweb/config.yaml` - Obsahuje `driver: kidsweb`
- `.github/copilot-instructions.md` - Dokumentácia pre AI agentov
