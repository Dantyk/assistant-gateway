# OpenWrt Plugin - Hierarchia inštrukcií

## 📚 Štruktúra dokumentácie

```
src/plugins/openwrt-adapter.md       # Generické SSH operácie pre všetky OpenWrt routery
├── instances/openwrt/kidsweb/       # Špecifická inštancia s HTTP rozšíreniami
│   ├── instructions.md              # Rozširuje generický adapter + HTTP API
│   └── config.yaml                  # HTTP + SSH konfigurácia
└── instances/openwrt/standardweb/   # Štandardná inštancia bez rozšírení
    ├── instructions.md              # Používa iba generický adapter
    └── config.yaml                  # Iba SSH konfigurácia
```

## 🔧 Generický OpenWrt Adapter

**Súbor**: `src/plugins/openwrt-adapter.md`

**Poskytuje základné SSH operácie**:
- `net_list`, `net_blocked`, `net_block`, `net_unblock` - Sieťové operácie
- `web_status`, `web_top`, `web_enable`, `web_disable` - Web monitoring
- `quota_set_limit` - Časové kvóty
- `semantic_map` - Vyhľadávanie zariadení

**Použitie**: Všetky OpenWrt inštancie dedia tieto operácie.

## 🎯 Inštancia: kidsweb (detský internet)

**Súbor**: `instances/openwrt/kidsweb/instructions.md`

**Pridáva HTTP API operácie**:
- `kids_report` - JSON report o používaní
- `kids_report_ip` - Report pre konkrétnu IP
- `kids_set_limit` - Nastaviť časový limit
- `kids_set_default_limit` - Predvolený limit
- `kids_block` / `kids_unblock` - HTTP blokovanie

**Protokol**: HTTP + SSH (fallback)
**Endpoint**: `http://192.168.1.233/cgi-bin/kidsreport.sh`

## 📡 Inštancia: standardweb (štandardný internet)

**Súbor**: `instances/openwrt/standardweb/instructions.md`

**Používa**: Iba generické SSH operácie z adaptera
**Rozšírenia**: Žiadne
**Protokol**: Iba SSH

## 🔄 Hierarchia dedenia

```
1. Generický adapter (openwrt-adapter.md)
   └─ Definuje základné SSH operácie
   
2. Inštancia (kidsweb/standardweb)
   ├─ Môže pridať vlastné operácie (kidsweb → HTTP API)
   ├─ Môže zakázať generické operácie (nezahrnúť v config.yaml)
   └─ Môže prepísať správanie (vlastné instructions.md)
```

## 📝 Ako pridať novú operáciu?

### Pre všetky OpenWrt inštancie:
1. Pridaj implementáciu do `src/plugins/openwrt-adapter.mjs`
2. Dokumentuj v `src/plugins/openwrt-adapter.md`
3. Pridaj do `ops` sekcie v každej inštancii

### Pre konkrétnu inštanciu (napr. kidsweb):
1. Pridaj implementáciu do `src/plugins/openwrt-adapter.mjs` (s podmienkou na inštanciu)
2. Dokumentuj v `instances/openwrt/kidsweb/instructions.md`
3. Pridaj do `ops` sekcie v `instances/openwrt/kidsweb/config.yaml`

## 🧪 Testovanie

- Generické SSH operácie: `node test-env-expand.mjs`
- Kidsweb HTTP API: `node test-kidsweb-http.mjs`
