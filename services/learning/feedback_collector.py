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
