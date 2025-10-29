#!/usr/bin/env node
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig, expandEnvInObject } from '../core/loader.mjs';
import { embeddingService } from '../core/embedding/embedding-service.mjs';

let Database = null;
try {
  const betterSqlite3 = await import('better-sqlite3');
  Database = betterSqlite3.default;
} catch (error) {
  console.warn('WARNING: better-sqlite3 not available, indexes will not be built:', error.message);
}

function readYaml(fp) {
  const txt = fs.readFileSync(fp, 'utf8');
  return YAML.parse(txt);
}

function normalize(vec) {
  let sum = 0;
  for (const v of vec) sum += v*v;
  const n = Math.sqrt(sum) || 1;
  return vec.map(v => v/n);
}

function ensureTables(db) {
  if (!Database) throw new Error('better-sqlite3 not available');
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS embeds(
      id INTEGER PRIMARY KEY,
      item TEXT NOT NULL,
      label TEXT,        -- aliasová "ľudská" nálepka (napr. 'teplota v obývačke')
      text TEXT NOT NULL,
      vec_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_embeds_item ON embeds(item);
  `);
}

function rebuildIndex(db, rows) {
  if (!Database) throw new Error('better-sqlite3 not available');
  const ins = db.prepare(`INSERT INTO embeds(item,label,text,vec_json) VALUES(?,?,?,?)`);
  const tr = db.transaction((rows) => {
    db.prepare('DELETE FROM embeds').run();
    for (const r of rows) ins.run(r.item, r.label, r.text, JSON.stringify(r.vec));
  });
  tr(rows);
}

function collectLabels(instPath, instCfg) {
  const lxFile = instCfg?.lexicon?.file;
  if (!lxFile) return [];
  const abs = path.resolve(instPath, lxFile);
  if (!fs.existsSync(abs)) return [];
  const data = readYaml(abs) || {};
  // očakáva sa:
  // items: [ { item: "...", names: ["alias1","alias2",...] }, ... ]
  const out = [];
  for (const it of (data.items || [])) {
    const itemName = String(it.item);
    const names = (it.names || []).map(s => String(s)).filter(Boolean);
    // ak nemá names, indexuj aspoň samotný item
    if (!names.length) out.push({ item: itemName, label: itemName, text: itemName });
    else names.forEach(n => out.push({ item: itemName, label: n, text: n }));
  }
  return out;
}

(async () => {
  try {
    if (!Database) {
      console.log('SQLite not available - will only validate embedding generation without creating indexes');
    }
    
    const cfg = loadConfig();
    const plugins = cfg.adapters || cfg.instances || [];
    const semanticInstances = plugins.filter(p => p.type === 'openhab' || p.type === 'openwrt' || p.type === 'notes');

    if (!semanticInstances.length) {
      console.log('Žiadne inštancie s možnou semantic podporou v konfigurácii.');
      process.exit(0);
    }

    let total = 0;
    for (const inst of semanticInstances) {
      const instPath = path.resolve(process.cwd(), inst.path);
      const instCfgPath = path.join(instPath, 'config.yaml');
      if (!fs.existsSync(instCfgPath)) { console.warn('Missing config:', instCfgPath); continue; }

      // načítaj + expandni env
      let instCfg = readYaml(instCfgPath) || {};
      instCfg = expandEnvInObject(instCfg);

      if (!instCfg?.semantic?.provider) {
        console.log(`[${inst.id}] semantic.provider not configured → preskakujem`);
        continue;
      }

      const labels = collectLabels(instPath, instCfg);
      if (!labels.length) {
        console.log(`[${inst.id}] lexicon empty or missing → preskakujem`);
        continue;
      }

      const texts = labels.map(l => l.text);
      
      if (!Database) {
        console.log(`[${inst.id}] SQLite not available, generating embeddings only for validation`);
        const vecs = await embeddingService.generateEmbeddings(texts, instCfg.semantic);
        console.log(`[${inst.id}] embeddings validated → ${texts.length} texts processed`);
        total += texts.length;
        continue;
      }

      const vecs = await embeddingService.generateEmbeddings(texts, instCfg.semantic);
      const rows = labels.map((l, i) => ({ ...l, vec: vecs[i] }));

      const idxPath = path.resolve(instPath, instCfg?.semantic?.index_path || './semantic.index.sqlite');
      const db = new Database(idxPath);
      ensureTables(db);
      rebuildIndex(db, rows);
      db.close();

      console.log(`[${inst.id}] index OK → ${rows.length} radov (${path.relative(process.cwd(), idxPath)})`);
      total += rows.length;
    }

    if (total === 0) console.log('Nebolo čo indexovať.');
  } catch (e) {
    console.error('build-index failed:', e.message || e);
    process.exit(1);
  }
})();
