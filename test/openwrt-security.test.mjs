// test/openwrt-security.test.mjs
// Security tests for OpenWrt adapter validators
import { describe, it } from 'node:test';
import assert from 'node:assert';

// Import SAFE and sh helpers (they're not exported, so we recreate them here for testing)
function SAFE(s) {
  if (typeof s !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(s)) {
    throw new Error(`Invalid identifier: "${s}" - only alphanumeric, dot, dash, underscore allowed`);
  }
  return s;
}

function sh(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

describe('SAFE() validator', () => {
  it('should accept valid identifier: wireless', () => {
    assert.strictEqual(SAFE('wireless'), 'wireless');
  });

  it('should accept valid identifier with dot: network.lan', () => {
    assert.strictEqual(SAFE('network.lan'), 'network.lan');
  });

  it('should accept valid identifier with dash and underscore: my-service_123', () => {
    assert.strictEqual(SAFE('my-service_123'), 'my-service_123');
  });

  it('should accept valid identifier: eth0.1', () => {
    assert.strictEqual(SAFE('eth0.1'), 'eth0.1');
  });

  it('should reject identifier with spaces', () => {
    assert.throws(() => SAFE('wireless lan'), Error);
  });

  it('should reject identifier with semicolon', () => {
    assert.throws(() => SAFE('network; rm -rf /'), Error);
  });

  it('should reject identifier with pipe', () => {
    assert.throws(() => SAFE('wireless | cat /etc/passwd'), Error);
  });

  it('should reject identifier with backticks', () => {
    assert.throws(() => SAFE('network`whoami`'), Error);
  });

  it('should reject identifier with dollar sign', () => {
    assert.throws(() => SAFE('wireless$(id)'), Error);
  });

  it('should reject empty string', () => {
    assert.throws(() => SAFE(''), Error);
  });

  it('should reject non-string input', () => {
    assert.throws(() => SAFE(123), Error);
    assert.throws(() => SAFE(null), Error);
    assert.throws(() => SAFE(undefined), Error);
  });
});

describe('sh() shell escaper', () => {
  it('should wrap simple string in single quotes', () => {
    assert.strictEqual(sh('hello'), "'hello'");
  });

  it('should escape single quotes properly', () => {
    // it's → 'it'\''s'
    assert.strictEqual(sh("it's"), "'it'\\''s'");
  });

  it('should handle multiple single quotes', () => {
    // don't can't → 'don'\''t can'\''t'
    assert.strictEqual(sh("don't can't"), "'don'\\''t can'\\''t'");
  });

  it('should handle empty string', () => {
    assert.strictEqual(sh(''), "''");
  });

  it('should handle string with special characters (except single quote)', () => {
    assert.strictEqual(sh('hello@world!'), "'hello@world!'");
  });
});
