// test/test-diacritics-normalize.mjs
// Test diacritic-insensitive matching

import { removeDiacritics, normalizeForMatching, containsKeyword, matchesAnyKeyword } from '../src/utils/text-normalize.mjs';

console.log('=== Test: Diacritic Normalization ===\n');

// Test 1: removeDiacritics
console.log('1. removeDiacritics():');
const testWords = [
  'žalúzia', 'scéna', 'teplota', 'poznámka',
  'zariadení', 'kvóta', 'heslo', 'zmena'
];
testWords.forEach(word => {
  const normalized = removeDiacritics(word);
  console.log(`  "${word}" → "${normalized}"`);
});

// Test 2: normalizeForMatching
console.log('\n2. normalizeForMatching():');
const testPhrases = [
  'Zapni svetlo v obývačke',
  'Ukáž zoznam zariadení',
  'Zmeň heslo na WiFi'
];
testPhrases.forEach(phrase => {
  const normalized = normalizeForMatching(phrase);
  console.log(`  "${phrase}" → "${normalized}"`);
});

// Test 3: containsKeyword
console.log('\n3. containsKeyword():');
const tests = [
  { text: 'ukaz zoznam zariadeni', keyword: 'zariadení', expected: true },
  { text: 'zmen heslo wifi', keyword: 'zmena', expected: false },
  { text: 'zmen heslo wifi', keyword: 'zmeň', expected: true },
  { text: 'zapni svetlo', keyword: 'svetlo', expected: true },
  { text: 'zaluzia dole', keyword: 'žalúzia', expected: true }
];
tests.forEach(({ text, keyword, expected }) => {
  const result = containsKeyword(text, keyword);
  const status = result === expected ? '✅' : '❌';
  console.log(`  ${status} "${text}" contains "${keyword}": ${result} (expected: ${expected})`);
});

// Test 4: matchesAnyKeyword
console.log('\n4. matchesAnyKeyword():');
const keywordTests = [
  { 
    text: 'ukaz zoznam zariadeni pre kidsweb',
    keywords: ['zariadení', 'devices', 'klienti'],
    expected: true
  },
  {
    text: 'zmen heslo na wifi',
    keywords: ['wifi', 'ssid', 'heslo'],
    expected: true
  },
  {
    text: 'zapni svetlo v obyvacke',
    keywords: ['svetlo', 'žiarovka', 'light'],
    expected: true
  },
  {
    text: 'ake je pocasie?',
    keywords: ['svetlo', 'teplota', 'scéna'],
    expected: false
  }
];
keywordTests.forEach(({ text, keywords, expected }) => {
  const result = matchesAnyKeyword(text, keywords);
  const status = result === expected ? '✅' : '❌';
  console.log(`  ${status} "${text}" matches [${keywords.join(', ')}]: ${result} (expected: ${expected})`);
});

console.log('\n=== All tests completed ===');
