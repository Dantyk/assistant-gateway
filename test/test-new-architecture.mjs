#!/usr/bin/env node

/**
 * Test novej capability-based architektúry:
 * - Adapter = technologická vrstva (openhab, openwrt, notes)
 * - Profile = užívateľské preference (smarthome, intranet, global)
 * - Capability = čo môže adaptér robiť (lights.set, wifi.password.set, ...)
 * - ACL = kto môže použiť ktoré capabilities
 * 
 * Architektúra:
 * - Planner: Intent → Capability → ACL → Profile Stack → Scoring → Selection
 * - Dispatcher: Execute tool calls based on plan
 * - Profiles: smarthome (oh_home + oh_cabin), intranet (kidsweb + standardweb), global (notes)
 */

import { loadConfig } from '../src/core/loader.mjs';
import { plan } from '../src/core/router/planner.mjs';
import { dispatchViaPlan } from '../src/core/exec/dispatcher.mjs';

console.log('🧪 TEST NOVEJ CAPABILITY-BASED ARCHITEKTÚRY\n');
console.log('='.repeat(70));

async function runTests() {
  try {
    const cfg = await loadConfig();
    
    // Test 1: Konfigurácia adaptérov
    console.log('\n📋 TEST 1: Konfigurácia adaptérov (capability-based)');
    console.log('-'.repeat(70));
    
    const adapters = cfg.adapters || [];
    const expectedAdapters = [
      { id: 'oh_home', type: 'openhab', tags: ['smarthome', 'home'] },
      { id: 'oh_cabin', type: 'openhab', tags: ['smarthome', 'cabin'] },
      { id: 'kidsweb', type: 'openwrt', tags: ['intranet', 'router'] },
      { id: 'standardweb', type: 'openwrt', tags: ['intranet', 'router'] },
      { id: 'global_notes', type: 'notes', tags: ['notes', 'global'] }
    ];
    
    console.log(`✅ Configured adapters: ${adapters.length}`);
    for (const expected of expectedAdapters) {
      const adapter = adapters.find(a => a.id === expected.id);
      if (adapter) {
        const typeMatch = adapter.type === expected.type;
        const tagsMatch = expected.tags.some(t => adapter.tags?.includes(t));
        const status = (typeMatch && tagsMatch) ? '✅' : '⚠️';
        console.log(`   ${status} ${expected.id} (${adapter.type})`);
        console.log(`      Tags: ${adapter.tags?.join(', ') || 'none'}`);
        console.log(`      Capabilities: ${adapter.capabilities?.inherit ? 'inherited' : 'custom'}`);
      } else {
        console.log(`   ❌ ${expected.id} - CHÝBA!`);
      }
    }
    
    // Test 2: Konfigurácia profilov
    console.log('\n📋 TEST 2: Konfigurácia profilov');
    console.log('-'.repeat(70));
    
    const profiles = cfg.profiles || [];
    const expectedProfiles = [
      { id: 'smarthome', tags: ['smarthome', 'home'] },
      { id: 'intranet', tags: ['intranet', 'router'] },
      { id: 'global', tags: ['notes', 'global'] }
    ];
    
    console.log(`✅ Configured profiles: ${profiles.length}`);
    for (const expected of expectedProfiles) {
      const profile = profiles.find(p => p.id === expected.id);
      if (profile) {
        console.log(`   ✅ ${expected.id}`);
        console.log(`      Name: ${profile.name}`);
        console.log(`      Prefer tags: ${profile.prefer_tags?.join(', ') || 'none'}`);
        console.log(`      Default adapter: ${profile.default_adapter || 'none'}`);
        console.log(`      Fallback: ${profile.fallback_profile || 'none'}`);
      } else {
        console.log(`   ❌ ${expected.id} - CHÝBA!`);
      }
    }
    
    // Test 3: ACL konfigurácia
    console.log('\n📋 TEST 3: ACL konfigurácia (capability-based)');
    console.log('-'.repeat(70));
    
    const acl = cfg.acl || {};
    const roles = acl.roles || {};
    const expectedRoles = ['admin', 'parent', 'kid', 'guest'];
    
    console.log(`✅ Configured roles: ${Object.keys(roles).length}`);
    for (const roleName of expectedRoles) {
      const role = roles[roleName];
      if (role) {
        const allowCount = role.allow_capabilities?.length || 0;
        const denyCount = role.deny_capabilities?.length || 0;
        console.log(`   ✅ ${roleName}`);
        console.log(`      Allow: ${allowCount} capabilities`);
        console.log(`      Deny: ${denyCount} capabilities`);
        
        // Show first 3 allows
        if (role.allow_capabilities?.length > 0) {
          const sample = role.allow_capabilities.slice(0, 3).join(', ');
          console.log(`      Sample allows: ${sample}${allowCount > 3 ? ', ...' : ''}`);
        }
      } else {
        console.log(`   ❌ ${roleName} - CHÝBA!`);
      }
    }
    
    // Test 4: Planner routing test (smarthome)
    console.log('\n📋 TEST 4: Planner routing - smarthome query');
    console.log('-'.repeat(70));
    
    try {
      const planResult = await plan({
        text: 'zapni svetlo v obývačke',
        user: 'test_admin',
        context: {
          cfg,
          role: 'admin',
          lastProfile: 'smarthome'
        }
      });
      
      console.log(`✅ Action: ${planResult.action}`);
      console.log(`   Capability: ${planResult.capabilityId || 'none'}`);
      console.log(`   Selected adapter: ${planResult.selectedAdapterId || 'none'}`);
      console.log(`   Confidence: ${planResult.confidence?.toFixed(3) || 'N/A'}`);
      
      if (planResult.action === 'execute') {
        console.log(`   ✅ Successfully routed to adapter`);
      } else {
        console.log(`   ⚠️  Action is not 'execute': ${planResult.action}`);
      }
    } catch (err) {
      console.log(`   ❌ Planner test failed: ${err.message}`);
    }
    
    // Test 5: Planner routing test (intranet)
    console.log('\n� TEST 5: Planner routing - intranet query');
    console.log('-'.repeat(70));
    
    try {
      const planResult = await plan({
        text: 'zmeň heslo na wifi',
        user: 'test_admin',
        context: {
          cfg,
          role: 'admin',
          lastProfile: 'intranet'
        }
      });
      
      console.log(`✅ Action: ${planResult.action}`);
      console.log(`   Capability: ${planResult.capabilityId || 'none'}`);
      console.log(`   Selected adapter: ${planResult.selectedAdapterId || 'none'}`);
      console.log(`   Confidence: ${planResult.confidence?.toFixed(3) || 'N/A'}`);
      
      if (planResult.action === 'execute') {
        console.log(`   ✅ Successfully routed to adapter`);
      } else {
        console.log(`   ⚠️  Action is not 'execute': ${planResult.action}`);
      }
    } catch (err) {
      console.log(`   ❌ Planner test failed: ${err.message}`);
    }
    
    // Test 6: ACL enforcement (kid role denied)
    console.log('\n📋 TEST 6: ACL enforcement - kid role denied');
    console.log('-'.repeat(70));
    
    try {
      const planResult = await plan({
        text: 'zmeň heslo na wifi',
        user: 'test_kid',
        context: {
          cfg,
          role: 'kid',
          lastProfile: 'intranet'
        }
      });
      
      console.log(`✅ Action: ${planResult.action}`);
      console.log(`   Reason: ${planResult.reason || 'none'}`);
      
      if (planResult.action === 'forbidden') {
        console.log(`   ✅ Correctly denied by ACL`);
      } else {
        console.log(`   ⚠️  Expected 'forbidden', got: ${planResult.action}`);
      }
    } catch (err) {
      console.log(`   ❌ ACL test failed: ${err.message}`);
    }
    
    // Summary
    console.log('\n' + '='.repeat(70));
    console.log('✅ NOVÁ CAPABILITY-BASED ARCHITEKTÚRA');
    console.log('   • Adapter = technológia (openhab, openwrt, notes)');
    console.log('   • Profile = užívateľský kontext (smarthome, intranet, global)');
    console.log('   • Capability = akcia (lights.set, wifi.password.set, ...)');
    console.log('   • ACL = capability-based permissions (admin/parent/kid/guest)');
    console.log('   • Planner = Intent → Capability → ACL → Scoring → Selection');
    console.log('   • Backward compat: _legacy mappings pre staré domény');
    console.log('='.repeat(70) + '\n');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  }
}

runTests();
