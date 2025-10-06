# Assistant Gateway

Modulárny asistent s architektúrou **semantic → exec (get|set)**:
- **core**: notes (SQLite) + semantic cez **OpenAI embeddings**
- **pluginy**: openhab (REST), openwrt (SSH), … (oddelené YAML + kód)
- tajomstvá výhradne v `.env` / `/run/secrets/*`
- jednoduchý web klient v `public/` na `/assistant`

## Rýchly štart
```bash
cp .env.example .env
npm i
npm run build-index
npm start
# → http://localhost:8088/assistant
```

## CLI test
```bash
npm run ask
```
