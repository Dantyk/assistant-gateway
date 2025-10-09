// src/plugins/notes-adapter.mjs
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { embeddingService } from '../core/embedding/embedding-service.mjs';

function now() { return Math.floor(Date.now()/1000); }

function loadLexicon(instPath, instCfg) {
  const lxFile = instCfg?.lexicon?.file;
  if (!lxFile) return [];
  const abs = path.resolve(instPath, lxFile);
  if (!fs.existsSync(abs)) return [];
  const txt = fs.readFileSync(abs, 'utf8');
  const data = YAML.parse(txt) || {};
  return data.items || [];
}

function simpleSemanticMap(lex, query, topK = 5) {
  const q = query.toLowerCase();
  const scored = [];
  for (const it of lex) {
    const item = String(it.item);
    const names = (it.names || []).map(s => String(s).toLowerCase());
    let score = 0;
    if (item.toLowerCase().includes(q)) score += 1;
    for (const n of names) {
      if (n.includes(q)) score += 0.8;
    }
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a,b) => b.score - a.score);
  return scored.slice(0, topK);
}

function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length && i < b.length; i++) s += a[i]*b[i];
  return s;
}

async function embedQuery(text, semanticConfig) {
  return await embeddingService.generateQueryEmbedding(text, semanticConfig);
}

function searchIndex(instPath, instCfg, qvec, topK) {
  const idxPath = path.resolve(instPath, instCfg?.semantic?.index_path || './semantic.index.sqlite');
  if (!fs.existsSync(idxPath)) return null;
  const db = new Database(idxPath, {});
  try {
    const rows = db.prepare(`SELECT item, text, vec_json FROM embeds`).all();
    const scores = new Map(); // item -> max score
    for (const r of rows) {
      const v = JSON.parse(r.vec_json);
      const s = cosine(qvec, v);
      const prev = scores.get(r.item);
      if (prev == null || s > prev) scores.set(r.item, s);
    }
    return Array.from(scores.entries())
      .map(([item, score]) => ({ item, score }))
      .sort((a,b)=>b.score-a.score)
      .slice(0, topK);
  } finally {
    try { db.close(); } catch {}
  }
}

function openDb(instancePath, instCfg) {
  const dsn = instCfg?.connection?.dsn || 'file:./notes.db?mode=rwc';
  let openDsn = dsn;

  if (dsn.startsWith('file:')) {
    const uriNoParams = dsn.slice(5).split('?')[0] || './notes.db';
    const filePath = path.resolve(instancePath, uriNoParams);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    // ak je path relatívna, predbiehni ju absolútnou, ponechaj query
    const query = dsn.includes('?') ? '?' + dsn.split('?')[1] : '';
    openDsn = 'file:' + filePath + query;
  }

  const db = new Database(openDsn, { uri: true });
  const prag = instCfg?.connection?.pragmas || {};
  if (prag.journal_mode) db.pragma(`journal_mode = ${prag.journal_mode}`);
  return db;
}

function ensureSchema(db, instCfg) {
  const table = instCfg?.table || 'notes';
  const c = Object.assign({
    key: 'key',
    value: 'value',
    tags: 'tags',
    updated_at: 'updated_at',
    expires_at: 'expires_at'
  }, instCfg?.columns || {});
  db.prepare(`
    CREATE TABLE IF NOT EXISTS ${table}(
      id INTEGER PRIMARY KEY,
      ${c.key} TEXT NOT NULL UNIQUE,
      ${c.value} TEXT NOT NULL,
      ${c.tags} TEXT,
      ${c.updated_at} INTEGER NOT NULL,
      ${c.expires_at} INTEGER
    )
  `).run();
  return { table, c };
}

export async function handle(ctx) {
  const { instancePath, instanceConfig, op, args } = ctx;

  const db = openDb(instancePath, instanceConfig);
  const { table, c } = ensureSchema(db, instanceConfig);

  const ok  = (payload)=>({ ok:true, ...payload });
  const err = (msg)=>({ ok:false, error:String(msg) });

  try {
    if (op === 'notes_dump') {
      const limit = Math.max(1, Math.min(1000, parseInt(args?.limit ?? 500, 10)));
      const rows = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u, ${c.expires_at} e
                               FROM ${table}
                               WHERE (${c.expires_at} IS NULL OR ${c.expires_at} > ?)
                               ORDER BY ${c.key} LIMIT ?`)
                     .all(now(), limit);
      const items = rows.map(r => ({ key: r.k, value: JSON.parse(r.v), tags: r.t, updated_at: r.u, expires_at: r.e }));
      return ok({ items });
    }

    if (op === 'note_set') {
      const key = args?.key;
      if (!key) return err('key required');
      const value = JSON.stringify(args?.value ?? null);
      const tags = args?.tags != null ? String(args.tags) : null;
      const exp  = args?.expires_at ?? null;
      db.prepare(`
        INSERT INTO ${table}(${c.key},${c.value},${c.tags},${c.updated_at},${c.expires_at})
        VALUES(?,?,?,?,?)
        ON CONFLICT(${c.key}) DO UPDATE SET
          ${c.value}=excluded.${c.value},
          ${c.tags}=excluded.${c.tags},
          ${c.updated_at}=excluded.${c.updated_at},
          ${c.expires_at}=excluded.${c.expires_at}
      `).run(String(key), value, tags, now(), exp);
      return ok({ key });
    }

    if (op === 'note_get') {
      const key = args?.key;
      if (!key) return err('key required');
      const r = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u, ${c.expires_at} e
                            FROM ${table}
                            WHERE ${c.key}=? AND (${c.expires_at} IS NULL OR ${c.expires_at} > ?)`)
                   .get(String(key), now());
      if (!r) return ok({ record: null });
      return ok({ record: { key: r.k, value: JSON.parse(r.v), tags: r.t, updated_at: r.u, expires_at: r.e } });
    }

    if (op === 'notes_search') {
      const prefix = args?.prefix;
      if (prefix == null) return err('prefix required');
      const limit = Math.max(1, Math.min(1000, parseInt(args?.limit ?? 200, 10)));
      const esc = String(prefix).replace(/([%_\\])/g, '\\$1');
      const rows = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u, ${c.expires_at} e
                               FROM ${table}
                               WHERE ${c.key} LIKE ? ESCAPE '\\'
                               AND (${c.expires_at} IS NULL OR ${c.expires_at} > ?)
                               ORDER BY ${c.key} LIMIT ?`)
                     .all(esc + '%', now(), limit);
      const items = rows.map(r => ({ key: r.k, value: JSON.parse(r.v), tags: r.t, updated_at: r.u, expires_at: r.e }));
      return ok({ items });
    }

    if (op === 'note_delete') {
      const key = args?.key;
      if (!key) return err('key required');
      db.prepare(`DELETE FROM ${table} WHERE ${c.key}=?`).run(String(key));
      return ok({ deleted: String(key) });
    }

    if (op === 'semantic_map') {
      const { query, top_k = 5 } = args || {};
      if (!query) return err('query required');

      // Prefer embeddings index, fallback na lexikon
      if (instanceConfig?.semantic?.provider) {
        try {
          const qvec = await embedQuery(query, instanceConfig.semantic);
          const hits = searchIndex(instancePath, instanceConfig, qvec, top_k);
          if (hits && hits.length) return ok({ items: hits });
        } catch (e) {
          console.error('[notes-adapter] Embedding query failed, falling back to lexicon:', e);
          // padni na lexikon
        }
      }

      const lex = loadLexicon(instancePath, instanceConfig);
      const items = simpleSemanticMap(lex, query, top_k);
      return ok({ items });
    }

    return err(`unknown op: ${op}`);
  } catch (e) {
    return err(e?.message || e);
  } finally {
    try { db.close(); } catch {}
  }
}
