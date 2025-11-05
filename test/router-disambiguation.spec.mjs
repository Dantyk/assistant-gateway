import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../src/router/route.mjs';

const cfg = {
  auth: { policies: { domains: {
    'my-smarthome': { allowed_roles: ['admin','parent','guest'] },
    'my-intranet': { allowed_roles: ['admin','parent','guest'] }
  } } },
  domains_router: {
    router: { scoring: { weights: { semantic: 0.0, keyword_bm25: 1.0, prior_last_domain: 0.0, capability_match: 0.0 }, margin_delta: 0.06 } },
    disambiguation: { enabled: true, ask_if_margin_below: 0.06 },
    fallback_domain: 'general'
  },
  domains: [
    { name: 'my-smarthome', signals: { keywords: { positive: ['svetlo','žiarovka'], negative: ['ssid','wifi'] }, regex: [], capabilities: { allow: ['lights'], deny: [] } } },
    { name: 'my-intranet', signals: { keywords: { positive: ['wifi','ssid','heslo'], negative: ['svetlo'] }, regex: [], capabilities: { allow: ['wifi'], deny: [] } } }
  ]
};

test('disambiguation triggers when scores are close (Δ < 0.06)', async () => {
  // Message that matches both domains weakly (no semantic, only keywords)
  // e.g., mentions both svetlo (smarthome) and wifi (intranet)
  const msg = 'riešim svetlo aj wifi';
  const res = await route(msg, cfg, { role: 'guest' });

  // Expect ask_user action when the top-2 are very close
  assert.ok(res?.action === 'ask_user' || res?.reason === 'disambiguation_fallback', 'Should request disambiguation');
  // Ensure ranking is present for debugging
  assert.ok(Array.isArray(res.all) && res.all.length >= 2, 'Should include ranked candidates');
});

test('rbac pre-filter excludes restricted domain for kid role', async () => {
  const kidCfg = {
    ...cfg,
    auth: { policies: { domains: {
      'my-smarthome': { allowed_roles: ['admin','parent','guest','kid'] },
      'my-intranet': { allowed_roles: ['admin','parent'] }
    } } },
  };

  const res = await route('zmeň heslo na wifi', kidCfg, { role: 'kid' });
  // my-intranet is not eligible -> fallback to general or ask_user shouldn't include intranet
  const names = (res.all || []).map(c => c.domainName);
  assert.ok(!names.includes('my-intranet'), 'Kid role should not see my-intranet');
});
