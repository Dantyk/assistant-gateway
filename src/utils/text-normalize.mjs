// src/utils/text-normalize.mjs
// Text normalization utilities (remove diacritics, case folding)

/**
 * Remove diacritics from Slovak/Czech text
 * Converts: á→a, é→e, í→i, ó→o, ú→u, ý→y, ž→z, š→s, č→c, ť→t, ď→d, ľ→l, ň→n, ŕ→r
 * 
 * @param {string} text - Input text with diacritics
 * @returns {string} Text without diacritics
 */
export function removeDiacritics(text) {
  if (!text) return '';
  
  return text
    .normalize('NFD') // Decompose combined characters (á → a + ́)
    .replace(/[\u0300-\u036f]/g, '') // Remove combining diacritical marks
    .toLowerCase();
}

/**
 * Normalize text for fuzzy matching
 * - Removes diacritics
 * - Converts to lowercase
 * - Normalizes whitespace
 * 
 * @param {string} text - Input text
 * @returns {string} Normalized text
 */
export function normalizeForMatching(text) {
  if (!text) return '';
  
  return removeDiacritics(text)
    .trim()
    .replace(/\s+/g, ' '); // Collapse multiple spaces
}

/**
 * Check if text contains keyword (diacritic-insensitive)
 * 
 * @param {string} text - Text to search in
 * @param {string} keyword - Keyword to find
 * @returns {boolean} True if keyword found
 */
export function containsKeyword(text, keyword) {
  return normalizeForMatching(text).includes(normalizeForMatching(keyword));
}

/**
 * Check if text matches any keyword from array (diacritic-insensitive)
 * 
 * @param {string} text - Text to search in
 * @param {string[]} keywords - Array of keywords
 * @returns {boolean} True if any keyword matches
 */
export function matchesAnyKeyword(text, keywords) {
  if (!keywords || keywords.length === 0) return false;
  
  const normalizedText = normalizeForMatching(text);
  return keywords.some(kw => normalizedText.includes(normalizeForMatching(kw)));
}
