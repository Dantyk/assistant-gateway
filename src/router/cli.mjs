#!/usr/bin/env node
// Router CLI: evaluate message and print best domain + top candidates
import { route } from './route.mjs';

function parseArgs(argv) {
  const args = { msg: '', role: 'guest' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--msg' && i + 1 < argv.length) { args.msg = argv[++i]; continue; }
    if (a === '--role' && i + 1 < argv.length) { args.role = argv[++i]; continue; }
  }
  return args;
}

function fallbackSampleConfig() {
  return {
    auth: {
      policies: {
        domains: {
          'my-smarthome': { allowed_roles: ['admin','parent','guest'] },
          'my-intranet': { allowed_roles: ['admin','parent'] }
        }
      }
    },
    domains_router: {
      router: { scoring: { weights: { semantic: 0.4, keyword_bm25: 0.4, prior_last_domain: 0.1, capability_match: 0.1 }, margin_delta: 0.06 } },
      disambiguation: { enabled: true, ask_if_margin_below: 0.06 },
      fallback_domain: 'general'
    },
    domains: [
      { name: 'my-smarthome', signals: { keywords: { positive: ['svetlo','scéna','roleta'], negative: ['ssid','wifi','firewall'] }, regex: [], capabilities: { allow: ['lights','scenes','blinds'], deny: [] } } },
      { name: 'my-intranet', signals: { keywords: { positive: ['wifi','ssid','heslo','firewall','kidsweb'], negative: ['svetlo','scéna'] }, regex: [], capabilities: { allow: ['wifi','firewall','kids'], deny: ['zigbee','z-wave'] } } }
    ]
  };
}

async function main() {
  const { msg, role } = parseArgs(process.argv);
  if (!msg) {
    console.error('Usage: node src/router/cli.mjs --msg "tvoja správa" [--role parent|kid|guest|admin]');
    process.exit(1);
  }

  // Try config from loader (inside route), but if domains chýbajú, použijeme fallback
  const ctx = { role };
  let res = await route(msg, ctx);
  if (!res || (Array.isArray(res.all) && res.all.length === 0)) {
    // likely missing domains in main config, use sample
    const cfg = fallbackSampleConfig();
    res = await route(msg, cfg, ctx);
  }

  if (res?.action === 'ask_user') {
    console.log('Action: ask_user');
    console.log('Message:', res.message || 'Vyzerá, že môže ísť o viac oblastí.');
    if (Array.isArray(res.options)) {
      const opts = res.options.map(o => o?.label || o?.domainName || 'unknown').slice(0, 3);
      console.log('Options:', opts.join(', '));
    }
  } else {
    console.log('Best domain:', res?.domain, 'score:', Number(res?.score || 0).toFixed(3), 'reason:', res?.reason);
  }

  const top = (res?.all || []).slice(0, 5);
  console.log('\nTop candidates:');
  for (const c of top) {
    console.log(` - ${c.domainName}  score=${Number(c.score || 0).toFixed(3)}  sem=${c.semantic?.toFixed?.(3) ?? 0}  kw=${c.signals?.keyword?.toFixed?.(3) ?? 0}`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
