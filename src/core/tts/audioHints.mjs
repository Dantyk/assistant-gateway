// src/core/tts/audioHints.mjs
// Audio hinting pre TTS: optimalizácia čítania IP adries, MAC adries, technických detailov

/**
 * Transformuje text pre lepšiu TTS čitateľnosť
 * 
 * @param {string} text - Vstupný text
 * @param {object} options - Nastavenia
 * @param {string} options.ipMode - "last" (iba posledný oktet), "full" (celá IP), "mute" (nahraď textom)
 * @param {string} options.macMode - "mute" (nahraď textom "MAC"), "hint" (skráť)
 * @param {boolean} options.useSSML - Použiť SSML tagy (ak TTS podporuje)
 * @param {object} options.replacements - Custom text replacements { "pattern": "replacement" }
 * @returns {string} Upravený text pre TTS
 */
export function audioHints(text, options = {}) {
  const {
    ipMode = 'last',
    macMode = 'mute',
    useSSML = true,
    replacements = {}
  } = options;

  let result = text;

  // ─────────────────────────────────────────────────────────────────────────
  // 1. IP adresy
  // ─────────────────────────────────────────────────────────────────────────
  
  if (ipMode === 'last') {
    // Prečítaj iba posledný oktet (napr. "192.168.40.188" → "koncovka 188")
    result = result.replace(
      /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g,
      (match, o1, o2, o3, o4) => {
        // Zachovaj celú IP vo vizuálnom texte, ale TTS prečíta iba koncovku
        if (useSSML) {
          return `<say-as interpret-as="verbatim">${o1}.${o2}.${o3}.</say-as>${o4}`;
        }
        // Bez SSML: jednoduché skrátenie
        return `koncovka ${o4}`;
      }
    );
  } else if (ipMode === 'mute') {
    // Nahraď celú IP textom "IP adresa"
    result = result.replace(
      /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g,
      'IP adresa'
    );
  }
  // ipMode === 'full' → žiadna zmena

  // ─────────────────────────────────────────────────────────────────────────
  // 2. MAC adresy
  // ─────────────────────────────────────────────────────────────────────────
  
  if (macMode === 'mute') {
    // Odstráň celý riadok s MAC adresou (vrátane label)
    // Formáty: "MAC: xx:xx:xx:xx:xx:xx" alebo "- MAC: xx:xx:xx:xx:xx:xx"
    result = result.replace(
      /\s*-?\s*MAC:\s*([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}\s*/gi,
      ''
    );
    // Odstráň MAC adresy ktoré nemajú label
    result = result.replace(
      /\b([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}\b/g,
      ''
    );
  } else if (macMode === 'hint') {
    // Prečítaj iba posledné 2 bajty (napr. "aa:bb:cc:dd:ee:ff" → "koncovka ee-ff")
    result = result.replace(
      /\b([0-9a-fA-F]{2}[:-]){5}([0-9a-fA-F]{2})\b/g,
      (match, lastGroup, lastByte) => {
        const separator = match.includes(':') ? ':' : '-';
        const penultimate = match.split(separator)[4];
        if (useSSML) {
          return `<say-as interpret-as="verbatim">MAC</say-as> ${penultimate}-${lastByte}`;
        }
        return `MAC ${penultimate}-${lastByte}`;
      }
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 3. Markdown formátovanie (odstráň pre TTS)
  // ─────────────────────────────────────────────────────────────────────────
  
  // Odstráň bold/italic
  result = result.replace(/\*\*([^*]+)\*\*/g, '$1'); // **text** → text
  result = result.replace(/\*([^*]+)\*/g, '$1');     // *text* → text
  result = result.replace(/__([^_]+)__/g, '$1');     // __text__ → text
  result = result.replace(/_([^_]+)_/g, '$1');       // _text_ → text

  // Odstráň code blocks
  result = result.replace(/`([^`]+)`/g, '$1');       // `code` → code

  // Odstráň links
  result = result.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // [text](url) → text

  // Odstráň markdown headings
  result = result.replace(/^#+\s+/gm, '');

  // ─────────────────────────────────────────────────────────────────────────
  // 4. Custom replacements (z konfigurácie)
  // ─────────────────────────────────────────────────────────────────────────
  
  // Aplikuj custom replacements z config
  if (replacements && Object.keys(replacements).length > 0) {
    for (const [pattern, replacement] of Object.entries(replacements)) {
      // Case-insensitive word boundary match
      const regex = new RegExp(`\\b${pattern}\\b`, 'gi');
      result = result.replace(regex, replacement);
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // 5. Technické skratky (predvolené - ak nie sú v custom replacements)
  // ─────────────────────────────────────────────────────────────────────────
  
  // Predvolené technické výrazy so slovenskou výslovnosťou
  // Aplikujú sa len ak neboli definované v custom replacements
  const defaults = {
    'WiFi': 'vífí',
    'SSID': 'esesíde',
    'DHCP': 'déhácépé',
    'VPN': 'vépéen',
    'API': 'api',
    'HTTP': 'hátétépé',
    'HTTPS': 'hátétépées',
    'SSH': 'eséhá',
    'DNS': 'déenés',
    'URL': 'úerel',
    'IP': 'ípé'
  };
  
  // Aplikuj defaults len ak pattern nebol v custom replacements
  const customPatterns = Object.keys(replacements).map(p => p.toLowerCase());
  for (const [pattern, replacement] of Object.entries(defaults)) {
    if (!customPatterns.includes(pattern.toLowerCase())) {
      const regex = new RegExp(`\\b${pattern}\\b`, 'gi');
      result = result.replace(regex, replacement);
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 6. Čistenie whitespace
  // ─────────────────────────────────────────────────────────────────────────
  
  // Odstráň viacnásobné medzery
  result = result.replace(/\s+/g, ' ');
  
  // Odstráň medzery pred interpunkciou
  result = result.replace(/\s+([.,!?;:])/g, '$1');
  
  return result.trim();
}

/**
 * Detekuje či text obsahuje technické detaily (IP, MAC, ...)
 * Pomocná funkcia pre rozhodovanie kedy aplikovať audioHints
 * 
 * @param {string} text
 * @returns {boolean}
 */
export function hasTechnicalContent(text) {
  const ipPattern = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
  const macPattern = /\b([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}\b/;
  
  return ipPattern.test(text) || macPattern.test(text);
}
