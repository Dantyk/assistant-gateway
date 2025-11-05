#!/usr/bin/env python3
"""
Feedback Collector

Reads append-only JSONL feedback from var/routing_feedback.jsonl and produces
aggregated priors and PMI-like keyword weights per domain into
services/learning/weights.yaml.

No external libraries are used. The YAML output is simple and human-readable.

Input JSONL expected fields (flexible, unknown keys ignored):
  {
    "timestamp": 1730800000000,
    "actor": "user123",
    "message": "zapni svetlo v kuchyni",
    "chosen_domain": "my-smarthome",
    "candidates": ["my-smarthome","my-intranet"],
    "keywords": ["svetlo","kuchyňa"],
    "correct": true
  }

We use only chosen_domain (when correct==true) and message tokens/keywords.
"""

import os
import sys
import json
import math
import hashlib

FEEDBACK_PATH = os.path.join('var', 'routing_feedback.jsonl')
OUTPUT_PATH = os.path.join('services', 'learning', 'weights.yaml')


def tokenize(text):
    if not text:
        return []
    # simple, lowercase split on non-alphanum boundaries
    out = []
    buf = []
    for ch in text.lower():
        if ch.isalnum() or ch in ('á','ä','č','ď','é','ě','í','ĺ','ľ','ň','ó','ô','ŕ','ř','š','ť','ú','ů','ý','ž','-','_'):
            buf.append(ch)
        else:
            if buf:
                out.append(''.join(buf))
                buf = []
    if buf:
        out.append(''.join(buf))
    return out


def yaml_dump(data):
    """Very small YAML emitter for our nested dict/list use-case."""
    def emit(obj, indent=0):
        sp = '  ' * indent
        lines = []
        if isinstance(obj, dict):
            for k in obj:
                v = obj[k]
                if isinstance(v, (dict, list)):
                    lines.append(f"{sp}{k}:")
                    lines.extend(emit(v, indent+1))
                else:
                    if isinstance(v, str):
                        s = v.replace('"', '\\"')
                        lines.append(f"{sp}{k}: \"{s}\"")
                    elif v is None:
                        lines.append(f"{sp}{k}: null")
                    else:
                        lines.append(f"{sp}{k}: {v}")
        elif isinstance(obj, list):
            for item in obj:
                if isinstance(item, (dict, list)):
                    lines.append(f"{sp}-")
                    lines.extend(emit(item, indent+1))
                else:
                    if isinstance(item, str):
                        s = item.replace('"', '\\"')
                        lines.append(f"{sp}- \"{s}\"")
                    elif item is None:
                        lines.append(f"{sp}- null")
                    else:
                        lines.append(f"{sp}- {item}")
        else:
            # scalars
            if isinstance(obj, str):
                s = obj.replace('"', '\\"')
                lines.append(f"{sp}\"{s}\"")
            elif obj is None:
                lines.append(f"{sp}null")
            else:
                lines.append(f"{sp}{obj}")
        return lines

    return '\n'.join(emit(data)) + '\n'


def main():
    if not os.path.exists(FEEDBACK_PATH):
        print(f"[collector] No feedback log at {FEEDBACK_PATH}; nothing to do.")
        return 0

    domain_counts = {}
    token_counts = {}
    domain_token_counts = {}
    total_events = 0

    with open(FEEDBACK_PATH, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                ev = json.loads(line)
            except Exception:
                continue

            # consider only correct items (if field present); default: include
            if 'correct' in ev and not ev['correct']:
                continue

            domain = ev.get('chosen_domain') or ev.get('domain')
            if not domain:
                continue
            message = ev.get('message') or ''
            keywords = ev.get('keywords') or []
            toks = keywords if isinstance(keywords, list) and keywords else tokenize(message)
            toks = [t for t in toks if t]
            if not toks:
                continue

            total_events += 1
            domain_counts[domain] = domain_counts.get(domain, 0) + 1
            for t in toks:
                token_counts[t] = token_counts.get(t, 0) + 1
                key = (domain, t)
                domain_token_counts[key] = domain_token_counts.get(key, 0) + 1

    if total_events == 0:
        print("[collector] No usable events.")
        return 0

    # Priors per domain (normalized)
    priors = {}
    for d, c in domain_counts.items():
        priors[d] = c / float(total_events)

    # PMI-like weights: log( P(token|domain) / P(token) )
    # with Laplace smoothing
    weights = {}
    vocab_size = max(1, len(token_counts))
    for (d, t), c_dt in domain_token_counts.items():
        c_d = domain_counts.get(d, 0)
        c_t = token_counts.get(t, 0)
        p_t_given_d = (c_dt + 1.0) / (c_d + vocab_size)
        p_t = (c_t + 1.0) / (total_events + vocab_size)
        pmi = math.log(p_t_given_d / p_t)
        weights.setdefault(d, {})[t] = pmi

    out = {
        'priors': priors,
        'keywords': weights,
        'meta': {
            'events': total_events,
            'generated_at': __import__('time').strftime('%Y-%m-%dT%H:%M:%SZ', __import__('time').gmtime())
        }
    }

    # Ensure output directory exists
    out_dir = os.path.dirname(OUTPUT_PATH)
    if out_dir and not os.path.exists(out_dir):
        os.makedirs(out_dir, exist_ok=True)

    yaml_text = yaml_dump(out)
    with open(OUTPUT_PATH, 'w', encoding='utf-8') as w:
        w.write(yaml_text)

    print(f"[collector] Wrote weights to {OUTPUT_PATH}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
#!/usr/bin/env python3
# services/learning/feedback_collector.py
# Offline learning: spočíta priors a PMI váhy pre tokeny z feedback logu

import json
import math
import yaml
from pathlib import Path
from collections import defaultdict, Counter
from datetime import datetime

# Konfigurácia
FEEDBACK_LOG = Path("var/routing_feedback.jsonl")
OUTPUT_WEIGHTS = Path("services/learning/weights.yaml")
MIN_SAMPLES = 20  # Minimálny počet vzoriek pre doménu
SMOOTHING_ALPHA = 0.1  # Laplace smoothing pre PMI


def load_feedback_log(filepath):
    """
    Načíta feedback log (JSONL formát)
    Každý riadok: {"timestamp": "...", "message": "...", "chosen_domain": "...", "actor": "..."}
    """
    entries = []
    
    if not filepath.exists():
        print(f"⚠️  Feedback log {filepath} neexistuje.")
        return entries
    
    with open(filepath, 'r', encoding='utf-8') as f:
        for line_num, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                entry = json.loads(line)
                entries.append(entry)
            except json.JSONDecodeError as e:
                print(f"⚠️  Riadok {line_num}: Neplatný JSON - {e}")
                continue
    
    return entries


def tokenize(text):
    """
    Jednoduchá tokenizácia (lowercase, split by whitespace)
    """
    return text.lower().split()


def compute_priors(entries):
    """
    Spočíta priors (relatívna frekvencia) pre každú doménu
    """
    domain_counts = Counter(e['chosen_domain'] for e in entries)
    total = sum(domain_counts.values())
    
    if total == 0:
        return {}
    
    priors = {
        domain: count / total
        for domain, count in domain_counts.items()
    }
    
    return priors


def compute_pmi_weights(entries, smoothing=SMOOTHING_ALPHA):
    """
    Spočíta PMI-like váhy pre tokeny:
    PMI(token, domain) = log( P(token|domain) / P(token) )
    
    S Laplace smoothing:
    P(token|domain) = (count(token, domain) + α) / (total_tokens_in_domain + α * V)
    P(token) = (count(token) + α) / (total_tokens + α * V)
    
    Vracia: {domain: {token: pmi_weight}}
    """
    # Spočítaj tokeny per doména
    domain_tokens = defaultdict(Counter)
    all_tokens = Counter()
    
    for entry in entries:
        domain = entry['chosen_domain']
        tokens = tokenize(entry['message'])
        
        domain_tokens[domain].update(tokens)
        all_tokens.update(tokens)
    
    # Vocabulary size
    vocab = set(all_tokens.keys())
    V = len(vocab)
    
    if V == 0:
        return {}
    
    # Total tokens
    total_tokens = sum(all_tokens.values())
    
    # PMI per domain
    pmi_weights = {}
    
    for domain, token_counts in domain_tokens.items():
        domain_total = sum(token_counts.values())
        
        if domain_total == 0:
            continue
        
        pmi_weights[domain] = {}
        
        for token in vocab:
            # P(token|domain) s smoothing
            count_in_domain = token_counts.get(token, 0)
            p_token_given_domain = (count_in_domain + smoothing) / (domain_total + smoothing * V)
            
            # P(token) s smoothing
            count_global = all_tokens[token]
            p_token = (count_global + smoothing) / (total_tokens + smoothing * V)
            
            # PMI
            pmi = math.log(p_token_given_domain / p_token)
            
            # Ulož len pozitívne PMI (token je viac typický pre túto doménu)
            if pmi > 0:
                pmi_weights[domain][token] = round(pmi, 4)
    
    return pmi_weights


def filter_top_tokens(pmi_weights, top_k=50):
    """
    Ponechá len top-K tokenov pre každú doménu (podľa PMI)
    """
    filtered = {}
    
    for domain, tokens in pmi_weights.items():
        sorted_tokens = sorted(tokens.items(), key=lambda x: x[1], reverse=True)
        filtered[domain] = dict(sorted_tokens[:top_k])
    
    return filtered


def save_weights(priors, pmi_weights, output_path):
    """
    Zapíše priors a PMI váhy do YAML
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    
    data = {
        'metadata': {
            'generated_at': datetime.utcnow().isoformat() + 'Z',
            'version': '1.0'
        },
        'priors': priors,
        'pmi_weights': pmi_weights
    }
    
    with open(output_path, 'w', encoding='utf-8') as f:
        yaml.dump(data, f, allow_unicode=True, default_flow_style=False, sort_keys=False)
    
    print(f"✅ Weights zapísané do {output_path}")


def main():
    print("🔄 Načítavam feedback log...")
    entries = load_feedback_log(FEEDBACK_LOG)
    
    if not entries:
        print("❌ Žiadne záznamy v feedback logu.")
        return
    
    print(f"📊 Načítaných {len(entries)} záznamov")
    
    # Kontrola minimálneho počtu vzoriek
    domain_counts = Counter(e['chosen_domain'] for e in entries)
    domains_with_enough_samples = {
        d: c for d, c in domain_counts.items() if c >= MIN_SAMPLES
    }
    
    if not domains_with_enough_samples:
        print(f"⚠️  Žiadna doména nemá aspoň {MIN_SAMPLES} vzoriek.")
        print(f"   Počet vzoriek per doména: {dict(domain_counts)}")
        return
    
    print(f"✅ Domény s dostatočnými vzorkami: {list(domains_with_enough_samples.keys())}")
    
    # Filtruj len záznamy pre domény s dostatkom vzoriek
    filtered_entries = [
        e for e in entries
        if e['chosen_domain'] in domains_with_enough_samples
    ]
    
    print(f"📈 Počítam priors...")
    priors = compute_priors(filtered_entries)
    
    print(f"🔤 Počítam PMI váhy pre tokeny...")
    pmi_weights = compute_pmi_weights(filtered_entries)
    
    # Ponechaj len top-50 tokenov per doména
    pmi_weights = filter_top_tokens(pmi_weights, top_k=50)
    
    print(f"💾 Ukladám weights...")
    save_weights(priors, pmi_weights, OUTPUT_WEIGHTS)
    
    # Štatistiky
    print("\n📊 Výsledky:")
    print(f"   Priors:")
    for domain, prior in sorted(priors.items(), key=lambda x: x[1], reverse=True):
        print(f"      {domain}: {prior:.3f}")
    
    print(f"\n   PMI váhy (top-5 tokenov per doména):")
    for domain, tokens in pmi_weights.items():
        top5 = sorted(tokens.items(), key=lambda x: x[1], reverse=True)[:5]
        print(f"      {domain}: {', '.join(f'{t}({w:.2f})' for t, w in top5)}")
    
    print("\n✅ Hotovo!")


if __name__ == '__main__':
    main()
