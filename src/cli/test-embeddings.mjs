#!/usr/bin/env node
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig, expandEnvInObject } from '../core/loader.mjs';
import { embeddingService } from '../core/embedding/embedding-service.mjs';

function readYaml(fp) {
  const txt = fs.readFileSync(fp, 'utf8');
  return YAML.parse(txt);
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
    console.log('=== EMBEDDING SERVICE TEST (bez SQLite) ===');
    
    const cfg = loadConfig();
    const plugins = cfg.plugins || [];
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

      console.log(`[${inst.id}] Testing embeddings for ${labels.length} lexicon entries...`);
      console.log(`[${inst.id}] Provider: ${instCfg.semantic.provider}, Model: ${instCfg.semantic.embedding_model}`);
      
      const texts = labels.map(l => l.text);
      const startTime = Date.now();
      
      try {
        const vecs = await embeddingService.generateEmbeddings(texts, instCfg.semantic);
        const endTime = Date.now();
        
        console.log(`[${inst.id}] ✅ SUCCESS: Generated ${vecs.length} embeddings in ${endTime - startTime}ms`);
        if (vecs.length > 0) {
          console.log(`[${inst.id}] Sample embedding dimensions: ${vecs[0].length}`);
          console.log(`[${inst.id}] Sample texts: ${texts.slice(0, 3).join(', ')}${texts.length > 3 ? '...' : ''}`);
        }
        total += texts.length;
        
        // Test similarity search
        if (vecs.length > 1) {
          const testQuery = texts[0];
          console.log(`[${inst.id}] Testing similarity search with query: "${testQuery}"`);
          
          const candidates = labels.slice(0, 5).map(l => ({
            instance: inst.id,
            examples: [l.text]
          }));
          
          const results = await embeddingService.findSimilarCandidates(testQuery, candidates, instCfg.semantic, 0.1);
          console.log(`[${inst.id}] Similarity results: ${results.length} matches`);
          results.forEach(r => console.log(`  ${r.key}: ${r.score.toFixed(3)}`));
        }
        
      } catch (error) {
        console.error(`[${inst.id}] ❌ FAILED: ${error.message}`);
      }
      
      console.log(''); // prázdny riadok pre lepšiu čitateľnosť
    }

    console.log(`=== DOKONČENÉ: Testované ${total} textov z ${semanticInstances.length} inštancií ===`);
    
  } catch (e) {
    console.error('test failed:', e.message || e);
    process.exit(1);
  }
})();