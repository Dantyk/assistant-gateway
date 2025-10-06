import fs from "fs";
import { embedOpenAI } from "./provider-openai.mjs";

export function enumerateCandidates(cfg) {
  const out=[];
  for (const p of cfg.plugins) {
    const dom = p.name;
    const ops = p.configResolved.ops || {};
    for (const mode of ["get","set"]) {
      for (const [key,op] of Object.entries(ops[mode] || {})) {
        const text = [ ...(op.synonyms||[]), op.doc||"", dom, mode, key ].join(" | ");
        out.push({ id:`${dom}:${mode}:${key}`, domain:dom, key, mode, required_params: op.required_params||[], text });
      }
    }
  }
  return out;
}

export async function buildIndex(cfg) {
  const cands = enumerateCandidates(cfg);
  const embs = await embedOpenAI(cands.map(c=>c.text), cfg.semantic.openai.model);
  const index = cands.map((c,i)=>({ ...c, vec: embs[i] }));
  fs.writeFileSync("./vecdb/index.json", JSON.stringify(index));
  return index.length;
}

function cosine(a,b){let s=0,na=0,nb=0;for(let i=0;i<a.length;i++){s+=a[i]*b[i];na+=a[i]*a[i];nb+=b[i]*b[i];}return s/Math.sqrt(na*nb);}

let _idx=null;
function ensureIndex(){
  if (_idx) return _idx;
  if (!fs.existsSync("./vecdb/index.json")) throw new Error("Missing vecdb/index.json. Run `npm run build-index`.");
  _idx = JSON.parse(fs.readFileSync("./vecdb/index.json","utf8"));
  return _idx;
}

export async function semanticQuery(cfg, query) {
  const idx = ensureIndex();
  const [qvec] = await embedOpenAI([query], cfg.semantic.openai.model);
  const scored = idx.map(x=>({ ...x, score: cosine(qvec, x.vec) }))
    .sort((a,b)=>b.score-a.score)
    .slice(0, cfg.semantic.openai.top_k || 6)
    .filter(x => x.score >= (cfg.semantic.openai.min_confidence || 0.7));
  return {
    results: scored.map(x=>({
      domain: x.domain, key: x.key, suggested_mode: x.mode,
      required_params: x.required_params, score: Number(x.score.toFixed(3))
    }))
  };
}
