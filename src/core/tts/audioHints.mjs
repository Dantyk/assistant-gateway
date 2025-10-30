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
 * @returns {string} Upravený text pre TTS
 */
export function audioHints(text, options = {}) {
  const {
    ipMode = 'last',
    macMode = 'mute',
    useSSML = true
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
  // 4. Technické skratky (voliteľné rozšírenie)
  // ─────────────────────────────────────────────────────────────────────────
  
  // Nahraď časté technické výrazy čitateľnejšími verziami
  result = result.replace(/\bSSID\b/g, 'es-es-ai-dé');
  result = result.replace(/\bWiFi\b/gi, 'vaj-faj');
  result = result.replace(/\bDHCP\b/g, 'dé-há-cé-pé');
  result = result.replace(/\bVPN\b/g, 'vé-pé-en');
  result = result.replace(/\bAPI\b/g, 'a-pé-i');
  result = result.replace(/\bHTTP\b/g, 'há-té-té-pé');
  result = result.replace(/\bSSH\b/g, 'es-es-há');

  // ─────────────────────────────────────────────────────────────────────────
  // 5. Čistenie whitespace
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
