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

