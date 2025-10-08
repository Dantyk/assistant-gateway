# Doména: Smart Home

- Cieľ: zisťuj a nastavuj stav v OpenHAB podľa prirodzených viet.
- Najprv urč správnu inštanciu (domov/chata); ak dotaz obsahuje „doma“ aj „na chate“, spusti obe paralelne.
- GET: `semantic_map("<veta>")` → `hab_get_item(item, as_number:true)` → prirodzené zhrnutie.
- SET: rovnako, potom `hab_set_item(item, value)`; pri neistote vyžiadaj upresnenie.

Príklady:
- „Aká je teplota v obývačke?“
- „Zapni svetlo v kuchyni.“
- „Aká je teplota v obývačke na chate aj doma?“
