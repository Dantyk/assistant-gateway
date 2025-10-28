// src/plugins/notes-adapter.mjs
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { embeddingService } from '../../core/embedding/embedding-service.mjs';
import { 
  initVectorStore, 
  upsertEmbedding, 
  deleteEmbedding, 
  vectorSearch,
  reindexAllNotes,
  getVectorStats
} from '../../core/vector/vector-store.mjs';

function now() { return Math.floor(Date.now()/1000); }

// Module-scoped singleton for vector store
let _vectorDbInstance = null;
let _vectorDbPath = null;

/**
 * Base capabilities provided by Notes plugin
 * All notes adapters (memory, knowledge base) inherit these.
 * 
 * Note: Capability IDs are relaxed strings - adapters can define custom
 * capabilities beyond this base set. Use constants from types.mjs as helpers,
 * or define adapter-specific IDs as needed.
 */
export const BASE_CAPABILITIES = [
  {
    id: 'note.get',
    description: 'Get specific note by key',
    examples: ['poznámka', 'note', 'načítaj', 'zobraz', 'show', 'get'],
    operation: 'note_get',
    params: { required: ['key'] }
  },
  {
    id: 'note.set',
    description: 'Save or update note',
    examples: ['ulož', 'zapamätaj', 'zapíš', 'zapiš', 'save', 'remember', 'zaznamenaj', 'store'],
    operation: 'note_set',
    params: { required: ['key', 'value'] }
  },
  {
    id: 'notes.list',
    description: 'List all notes',
    examples: ['zoznam', 'list', 'všetky poznámky', 'all notes', 'show notes'],
    operation: 'notes_list',
    params: { required: [] }
  },
  {
    id: 'notes.search',
    description: 'Search notes by key prefix',
    examples: ['hľadaj', 'search', 'nájdi', 'find'],
    operation: 'notes_search',
    params: { required: ['prefix'] }
  },
  {
    id: 'notes.semantic_search',
    description: 'Semantic search in notes content',
    examples: ['nájdi poznámky o', 'find notes about', 'search for', 'hľadaj v obsahu'],
    operation: 'notes_semantic_search',
    params: { required: ['query'] }
  },
  {
    id: 'note.delete',
    description: 'Delete note',
    examples: ['vymaž', 'zmaž', 'delete', 'odstráň', 'remove'],
    operation: 'note_delete',
    params: { required: ['key'] }
  },
  {
    id: 'vectors.reindex',
    description: 'Reindex all notes for semantic search (admin only)',
    examples: ['reindex', 'reindexuj', 'rebuild index'],
    operation: 'vectors_reindex',
    params: { required: [] },
    tags: ['admin-only']
  }
];

/**
 * Get effective capabilities for this adapter instance
 * Applies disables and extras from adapter config
 */
export function getCapabilities(adapterConfig) {
  let capabilities = [...BASE_CAPABILITIES];
  
  const capConfig = adapterConfig?.capabilities || {};
  
  // Apply disables
  if (capConfig.disables && Array.isArray(capConfig.disables)) {
    const disabled = new Set(capConfig.disables);
    capabilities = capabilities.filter(cap => !disabled.has(cap.id));
  }
  
  // Add extras
  if (capConfig.extras && Array.isArray(capConfig.extras)) {
    capabilities = capabilities.concat(capConfig.extras);
  }
  
  return capabilities;
}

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

function parseCategory(tags) {
  if (!tags) return 'uncategorized';
  const parts = tags.split(',').map(t => t.trim());
  
  // Hľadaj kategórie s bodkou (semantic categories)
  const semanticCategories = parts.filter(t => t.includes('.'));
  if (semanticCategories.length > 0) {
    return semanticCategories[0]; // prvá semantic kategória
  }
  
  // Hľadaj známe domain kategórie
  const domainCategories = parts.filter(t => 
    ['smarthome', 'kidsweb', 'network', 'openhab', 'security', 'automation'].includes(t)
  );
  
  if (domainCategories.length > 0) {
    return `domain.${domainCategories[0]}`;
  }
  
  // Inak vráť prvý tag alebo uncategorized
  return parts.length > 0 ? `tag.${parts[0]}` : 'uncategorized';
}

// Helper funkcia pre semantic mapping (používa sa v note_set)
async function handleSemanticMap(instancePath, instanceConfig, query, topK = 5) {
  if (instanceConfig?.semantic?.provider) {
    try {
      const qvec = await embedQuery(query, instanceConfig.semantic);
      const hits = searchIndex(instancePath, instanceConfig, qvec, topK);
      if (hits && hits.length) return hits;
    } catch (e) {
      console.error('[notes-adapter] Embedding query failed in handleSemanticMap:', e);
    }
  }

  const lex = loadLexicon(instancePath, instanceConfig);
  return simpleSemanticMap(lex, query, topK);
}

// Nová funkcia pre domain-aware kategorizáciu
async function suggestDomainCategories(query, globalConfig) {
  const suggestions = [];
  
  // Použij domain routing logiku na identifikáciu relevantných domén
  if (globalConfig?.domains_router?.semantic?.enabled) {
    try {
      const { pickDomains } = await import('../core/router/domain-router.mjs');
      
      const actor = { id: 'system' };
      const domainNames = await pickDomains(query, globalConfig, actor);
      
      // Nájdeme domain objekty na základe názvov
      for (const domainName of domainNames) {
        const domainConfig = (globalConfig.domains || []).find(d => d.name === domainName);
        if (domainConfig && domainConfig.knowledge?.notes_instances) {
          suggestions.push({
            domain: domainName,
            notes_instances: domainConfig.knowledge.notes_instances,
            confidence: 0.7  // pickDomains má vlastnú logiku scoring
          });
        }
      }
      
    } catch (error) {
      console.warn('[notes-adapter] Domain routing failed:', error.message);
    }
  }
  
  // Fallback: global_notes ak žiadne domény
  if (suggestions.length === 0) {
    suggestions.push({
      domain: 'global',
      notes_instances: ['global_notes'],
      confidence: 0.3
    });
  }
  
  return suggestions;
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
  // NEW: notes.db is now in data/instances/
  const dsn = instCfg?.connection?.dsn || 'file:./notes.db?mode=rwc';
  
  if (dsn.startsWith('file:')) {
    const uriNoParams = dsn.slice(5).split('?')[0] || './notes.db';
    // Resolve to data/instances/ directory
    const filePath = path.resolve(instancePath, 'data/instances', path.basename(uriNoParams));
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    

    // Use direct file path instead of URI for better compatibility
    const db = new Database(filePath);
    const prag = instCfg?.connection?.pragmas || {};
    if (prag.journal_mode) db.pragma(`journal_mode = ${prag.journal_mode}`);
    return db;
  }

  // Fallback to original URI approach
  const db = new Database(dsn, { uri: true });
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
  
  // Initialize vector store if vector search is enabled (singleton pattern)
  let vectorDb = null;
  const vectorConfig = instanceConfig?.semantic?.vector_search;
  if (vectorConfig?.enabled) {
    const vectorDbPath = path.resolve(instancePath, 'vectors.db');
    
    // Reuse singleton instance if same path and connection is still open
    if (_vectorDbInstance && _vectorDbPath === vectorDbPath) {
      try {
        // Test if connection is still open
        _vectorDbInstance.prepare('SELECT 1').get();
        vectorDb = _vectorDbInstance;
      } catch (error) {
        // Connection closed, reinitialize
        console.log(`[notes-adapter] Vector store connection closed, reinitializing: ${vectorDbPath}`);
        _vectorDbInstance = null;
        _vectorDbPath = null;
      }
    }
    
    // Initialize if needed
    if (!vectorDb) {
      const dimension = vectorConfig.dimension || 384;
      const modelName = instanceConfig?.semantic?.embedding_model || 'unknown';
      vectorDb = initVectorStore(vectorDbPath, dimension, modelName);
      
      // Cache singleton
      _vectorDbInstance = vectorDb;
      _vectorDbPath = vectorDbPath;
      
      console.log(`[notes-adapter] Vector store initialized: ${vectorDbPath} (model=${modelName}, dim=${dimension})`);
    }
  }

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
      const value = args?.value ?? null;
      let tags = args?.tags != null ? String(args.tags) : null;
      const exp  = args?.expires_at ?? null;

      // Inteligentné kategorizovanie pomocou semantic vyhľadávania
      if (instanceConfig?.semantic?.provider && !tags) {
        try {
          console.log(`[notes-adapter] Auto-categorizing: "${key}"`);
          
          // Skúsime nájsť kategóriu na základe kľúča a hodnoty
          const searchText = `${key} ${typeof value === 'string' ? value : JSON.stringify(value)}`;
          
          // Použijeme semantic_map pre kategorizáciu
          const categoryResults = await handleSemanticMap(instancePath, instanceConfig, searchText, 3);

          
          if (categoryResults && categoryResults.length > 0) {
            // Použijeme najlepšie match ako tag
            const bestCategory = categoryResults[0];
            if (bestCategory.score > 0.15) { // threshold pre kategorizáciu
              tags = bestCategory.item.split('.')[0]; // napr. "openhab.items.lights" → "openhab"
              console.log(`[notes-adapter] Auto-categorized as: ${tags} (score: ${bestCategory.score.toFixed(3)})`);
            }
          }
        } catch (error) {
          console.warn('[notes-adapter] Auto-categorization failed:', error.message);
        }
      }

      const valueStr = JSON.stringify(value);
      db.prepare(`
        INSERT INTO ${table}(${c.key},${c.value},${c.tags},${c.updated_at},${c.expires_at})
        VALUES(?,?,?,?,?)
        ON CONFLICT(${c.key}) DO UPDATE SET
          ${c.value}=excluded.${c.value},
          ${c.tags}=excluded.${c.tags},
          ${c.updated_at}=excluded.${c.updated_at},
          ${c.expires_at}=excluded.${c.expires_at}
      `).run(String(key), valueStr, tags, now(), exp);
      
      // Store vector embedding if vector search is enabled
      if (vectorDb && instanceConfig?.semantic) {
        const embeddingText = `${key} ${typeof value === 'string' ? value : JSON.stringify(value)}`;
        await upsertEmbedding(vectorDb, key, embeddingText, instanceConfig.semantic);
      }
      
      return ok({ key, auto_tags: tags });
    }

    if (op === 'smart_note_set') {
      // Inteligentné uloženie s domain routing a multi-domain support
      const key = args?.key;
      if (!key) return err('key required');

      const value = args?.value ?? null;
      const globalConfig = args?.global_config; // konfigurácia celého systému
      const searchText = `${key} ${typeof value === 'string' ? value : JSON.stringify(value)}`;
      
      try {
        // 1. Identifikuj relevantné domény
        const domainSuggestions = await suggestDomainCategories(searchText, globalConfig);
        console.log(`[notes-adapter] Domain suggestions for "${key}":`, domainSuggestions);
        
        // 2. Ak aktuálna inštancia nie je v top suggestion, vráť recommendation
        const currentInstanceId = path.basename(instancePath); // napr. "global_notes"
        const topSuggestion = domainSuggestions[0];
        
        if (!topSuggestion.notes_instances.includes(currentInstanceId) && topSuggestion.confidence > 0.6) {
          return ok({ 
            key, 
            recommendation: {
              message: `Poznámka by mala byť uložená v doméne '${topSuggestion.domain}'`,
              suggested_instances: topSuggestion.notes_instances,
              confidence: topSuggestion.confidence,
              current_instance: currentInstanceId
            },
            stored: false
          });
        }
        
        // 3. Ulož do aktuálnej inštancie s domain-aware tagmi
        const exp = args?.expires_at ?? null;
        let tags = args?.tags != null ? String(args.tags) : topSuggestion.domain;
        
        // Automatická kategorizácia v rámci domény
        if (instanceConfig?.semantic?.provider) {
          try {
            const categoryResults = await handleSemanticMap(instancePath, instanceConfig, searchText, 3);
            if (categoryResults && categoryResults.length > 0) {
              const bestCategory = categoryResults[0];
              if (bestCategory.score > 0.15) {
                const domainTag = topSuggestion.domain;
                const categoryTag = bestCategory.item.split('.')[0];
                tags = `${domainTag},${categoryTag}`;
                console.log(`[notes-adapter] Multi-tags: ${tags} (score: ${bestCategory.score.toFixed(3)})`);
              }
            }
          } catch (error) {
            console.warn('[notes-adapter] Category detection failed:', error.message);
          }
        }
        
        const valueStr = JSON.stringify(value);
        db.prepare(`
          INSERT INTO ${table}(${c.key},${c.value},${c.tags},${c.updated_at},${c.expires_at})
          VALUES(?,?,?,?,?)
          ON CONFLICT(${c.key}) DO UPDATE SET
            ${c.value}=excluded.${c.value},
            ${c.tags}=excluded.${c.tags},
            ${c.updated_at}=excluded.${c.updated_at},
            ${c.expires_at}=excluded.${c.expires_at}
        `).run(String(key), valueStr, tags, now(), exp);
        
        return ok({ 
          key, 
          stored: true,
          domain_tags: tags,
          domain_info: topSuggestion
        });
        
      } catch (error) {
        console.error('[notes-adapter] Smart note set failed:', error);
        // Fallback na štandardné uloženie
        return handle({
          instancePath, instanceConfig, 
          op: 'note_set', 
          args: { key, value, expires_at: args?.expires_at, tags: args?.tags }
        });
      }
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
      
      // Delete vector embedding if vector search is enabled
      if (vectorDb) {
        deleteEmbedding(vectorDb, key);
      }
      
      return ok({ deleted: String(key) });
    }

    if (op === 'semantic_map') {
      const { query, top_k = 5 } = args || {};
      if (!query) return err('query required');

      const items = await handleSemanticMap(instancePath, instanceConfig, query, top_k);
      return ok({ items });
    }

    if (op === 'notes_semantic_search') {
      const { query, top_k = 10 } = args || {};
      if (!query) return err('query required');

      const limit = Math.max(1, Math.min(100, top_k));
      
      // Use vector search if enabled
      if (vectorDb && vectorConfig?.enabled && instanceConfig?.semantic) {
        console.log(`[notes-adapter] Using vector search for: "${query}"`);
        
        const minScore = vectorConfig.min_score || 0.5;
        const vectorResults = await vectorSearch(vectorDb, query, instanceConfig.semantic, limit, minScore);
        
        // Fetch full note data from notes database
        const items = [];
        for (const result of vectorResults) {
          const row = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u
                                  FROM ${table}
                                  WHERE ${c.key} = ?
                                  AND (${c.expires_at} IS NULL OR ${c.expires_at} > ?)`)
                       .get(result.note_key, now());
          
          if (row) {
            items.push({
              key: row.k,
              value: JSON.parse(row.v),
              tags: row.t,
              updated_at: row.u,
              match_type: 'vector',
              relevance: result.score
            });
          }
        }
        
        return ok({ items, total: items.length, search_method: 'vector' });
      }

      // Fallback to legacy search (tag-based + content)
      console.log(`[notes-adapter] Using legacy search for: "${query}"`);
      const results = [];

      // 1. Nájdi relevatné kategórie pomocí semantic mappingu
      const categories = await handleSemanticMap(instancePath, instanceConfig, query, 3);
      
      // 2. Vyhľadaj v databáze na základe kategórií a obsahu
      if (categories && categories.length > 0) {
        const categoryTags = categories.map(c => c.item.split('.')[0]).join('|');
        console.log(`[notes-adapter] Searching by categories: ${categoryTags}`);
        
        // Vyhľadaj podľa tagov (kategórií) - použijem LIKE namiesto REGEXP
        const tagConditions = categories.map(c => c.item.split('.')[0]).map(tag => `${c.tags} LIKE '%${tag}%'`).join(' OR ');
        const tagRows = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u
                                   FROM ${table}
                                   WHERE (${tagConditions})
                                   AND (${c.expires_at} IS NULL OR ${c.expires_at} > ?)
                                   ORDER BY ${c.updated_at} DESC LIMIT ?`)
                         .all(now(), limit);
        
        results.push(...tagRows.map(r => ({
          key: r.k, 
          value: JSON.parse(r.v), 
          tags: r.t, 
          updated_at: r.u,
          match_type: 'category',
          relevance: 0.8
        })));
      }

      // 3. Textové vyhľadávanie v kľúčoch a hodnotách
      const escapedQuery = String(query).replace(/([%_\\])/g, '\\$1');
      const contentRows = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u
                                     FROM ${table}
                                     WHERE (${c.key} LIKE ? ESCAPE '\\' OR ${c.value} LIKE ? ESCAPE '\\')
                                     AND (${c.expires_at} IS NULL OR ${c.expires_at} > ?)
                                     ORDER BY ${c.updated_at} DESC LIMIT ?`)
                               .all(`%${escapedQuery}%`, `%${escapedQuery}%`, now(), limit);
      
      results.push(...contentRows.map(r => ({
        key: r.k, 
        value: JSON.parse(r.v), 
        tags: r.t, 
        updated_at: r.u,
        match_type: 'content',
        relevance: 0.6
      })));

      // 4. Odstráň duplikáty a zoradi podľa relevancie
      const uniqueResults = [];
      const seen = new Set();
      
      for (const item of results) {
        if (!seen.has(item.key)) {
          seen.add(item.key);
          uniqueResults.push(item);
        }
      }
      
      uniqueResults.sort((a, b) => b.relevance - a.relevance);
      
      return ok({ 
        items: uniqueResults.slice(0, limit),
        categories_found: categories?.map(c => c.item) || [],
        search_method: 'legacy'
      });
    }

    if (op === 'migrate_notes_to_domain') {
      // Migrácia poznámok do správnych domén na základe semantic analysis
      const globalConfig = args?.global_config;
      const dryRun = args?.dry_run ?? true; // default je dry run
      const threshold = args?.threshold ?? 0.7; // vyššie threshold pre migráciu
      
      if (!globalConfig) return err('global_config required for migration');
      
      try {
        // 1. Načítaj všetky poznámky z aktuálnej inštancie
        const allRows = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u
                                   FROM ${table}
                                   WHERE ${c.expires_at} IS NULL OR ${c.expires_at} > ?`)
                           .all(now());
        
        const migrations = [];
        const currentInstanceId = path.basename(instancePath);
        
        for (const row of allRows) {
          const searchText = `${row.k} ${row.v}`;
          const domainSuggestions = await suggestDomainCategories(searchText, globalConfig);
          
          if (domainSuggestions.length > 0) {
            const topSuggestion = domainSuggestions[0];
            
            // Ak má vysokú confidence a doména nie je 'global' a aktuálna inštancia je global
            if (topSuggestion.confidence > threshold && 
                topSuggestion.domain !== 'global' &&
                currentInstanceId === 'global_notes') {
              
              migrations.push({
                key: row.k,
                value: JSON.parse(row.v),
                tags: row.t,
                updated_at: row.u,
                from_instance: currentInstanceId,
                to_domain: topSuggestion.domain,
                to_instances: topSuggestion.notes_instances,
                confidence: topSuggestion.confidence
              });
            }
          }
        }
        
        console.log(`[notes-adapter] Found ${migrations.length} notes for migration (threshold: ${threshold})`);
        
        if (dryRun) {
          return ok({
            dry_run: true,
            migrations_suggested: migrations.length,
            migrations: migrations.slice(0, 10), // max 10 pre preview
            total_notes: allRows.length
          });
        }
        
        // Skutočná migrácia - zatiaľ len označíme notes ako "migrated"
        // V skutočnosti by sme potrebovali prístup k ostatným inštanciám
        const migratedKeys = [];
        for (const migration of migrations) {
          // Označíme poznámku ako migrovanú pridaním tagu
          const currentTags = migration.tags || '';
          const newTags = currentTags ? `${currentTags},migrated:${migration.to_domain}` : `migrated:${migration.to_domain}`;
          
          db.prepare(`UPDATE ${table} SET ${c.tags} = ? WHERE ${c.key} = ?`)
            .run(newTags, migration.key);
          
          migratedKeys.push(migration.key);
        }
        
        return ok({
          dry_run: false,
          migrated_count: migratedKeys.length,
          migrated_keys: migratedKeys,
          note: "Notes marked for migration with 'migrated:domain' tag. Actual migration requires inter-instance coordination."
        });
        
      } catch (error) {
        console.error('[notes-adapter] Migration failed:', error);
        return err(`Migration failed: ${error.message}`);
      }
    }

    if (op === 'notes_list') {
      const { category, limit = 20, format = 'summary' } = args || {};
      
      // Get all notes
      const maxLimit = Math.max(1, Math.min(1000, parseInt(limit, 10)));
      const rows = db.prepare(`SELECT ${c.key} k, ${c.value} v, ${c.tags} t, ${c.updated_at} u, ${c.expires_at} e
                               FROM ${table}
                               WHERE (${c.expires_at} IS NULL OR ${c.expires_at} > ?)
                               ORDER BY ${c.updated_at} DESC LIMIT ?`)
                     .all(now(), maxLimit);
      
      let items = rows.map(r => ({ key: r.k, value: JSON.parse(r.v), tags: r.t, updated_at: r.u, expires_at: r.e }));
      
      // Filter by category if specified
      if (category) {
        items = items.filter(item => {
          const tags = item.tags || '';
          const parsedCategory = parseCategory(tags);
          return parsedCategory.includes(category.toLowerCase());
        });
      }
      
      // Format output based on request
      if (format === 'detailed') {
        return ok({ items, total: items.length, format: 'detailed' });
      } else {
        // Summary format - just key, preview, and category
        const summaryItems = items.map(item => ({
          key: item.key,
          preview: typeof item.value === 'string' 
            ? item.value.slice(0, 100) + (item.value.length > 100 ? '...' : '')
            : JSON.stringify(item.value).slice(0, 100) + '...',
          category: parseCategory(item.tags),
          updated: new Date(item.updated_at * 1000).toLocaleDateString('sk-SK')
        }));
        return ok({ items: summaryItems, total: summaryItems.length, format: 'summary' });
      }
    }

    if (op === 'notes_reindex_vectors') {
      if (!vectorDb) {
        return err('Vector search not enabled in config');
      }
      
      if (!instanceConfig?.semantic) {
        return err('Semantic config required for vector indexing');
      }
      
      console.log('[notes-adapter] Starting vector reindexing...');
      const stats = await reindexAllNotes(vectorDb, db, table, instanceConfig.semantic);
      
      return ok({
        message: 'Vector reindexing complete',
        ...stats
      });
    }
    
    if (op === 'notes_vector_stats') {
      if (!vectorDb) {
        return err('Vector search not enabled');
      }
      
      const stats = getVectorStats(vectorDb);
      return ok(stats);
    }

    return err(`unknown op: ${op}`);
  } catch (e) {
    return err(e?.message || e);
  } finally {
    try { db.close(); } catch {}
    try { if (vectorDb) vectorDb.close(); } catch {}
  }
}
