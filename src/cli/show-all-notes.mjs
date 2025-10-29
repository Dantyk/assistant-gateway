#!/usr/bin/env node

// CLI nástroj na zobrazenie všetkých poznámok podľa domén a kategórií
import { loadConfig } from '../core/loader.mjs';

function formatDate(timestamp) {
  if (!timestamp) return 'never';
  return new Date(timestamp * 1000).toLocaleString('sk-SK');
}

function parseCategory(tags) {
  if (!tags) return 'uncategorized';
  const parts = tags.split(',').map(t => t.trim());
  
  // Hľadaj kategórie s bodkou (semantic categories)
  const semanticCategories = parts.filter(t => t.includes('.'));
  if (semanticCategories.length > 0) {
    return semanticCategories[0]; // prvá semantic kategória
  }
  
  // Hľadaj známe domain kategórie
  const domainCategories = parts.filter(t => 
    ['smarthome', 'kidsweb', 'network', 'openhab', 'security', 'automation'].includes(t)
  );
  
  if (domainCategories.length > 0) {
    return `domain.${domainCategories[0]}`;
  }
  
  // Inak vráť prvý tag alebo uncategorized
  return parts.length > 0 ? `tag.${parts[0]}` : 'uncategorized';
}

function groupByCategory(notes) {
  const categories = {};
  for (const note of notes) {
    const category = parseCategory(note.tags);
    if (!categories[category]) categories[category] = [];
    categories[category].push(note);
  }
  return categories;
}

async function showNotesForDomain(domainName, notesInstances) {
  console.log(`\n🏠 ===== DOMAIN: ${domainName.toUpperCase()} =====`);
  
  for (const instanceId of notesInstances) {
    console.log(`\n📋 Instance: ${instanceId}`);
    console.log(`${'─'.repeat(50)}`);
    
    try {
      // Načítaj konfiguráciu inštancie
      const cfg = loadConfig();
      const instance = (cfg.adapters || cfg.instances || []).find(p => p.id === instanceId);
      
      if (!instance) {
        console.log(`❌ Instance ${instanceId} not found in config`);
        continue;
      }

      // Dynamicky import notes adapteru
      const { handle } = await import('../plugins/notes-adapter.mjs');
      
      const result = await handle({
        instancePath: instance.path,
        instanceConfig: instance,
        op: 'notes_dump',
        args: { limit: 1000 }
      });
      
      if (!result.ok) {
        console.log(`❌ Error: ${result.error || 'Unknown error'}`);
        continue;
      }

      const notes = result.items;
      
      if (notes.length === 0) {
        console.log(`📭 No notes found`);
        continue;
      }

      console.log(`📊 Total notes: ${notes.length}\n`);
      
      const categories = groupByCategory(notes);
      
      for (const [category, categoryNotes] of Object.entries(categories)) {
        console.log(`📂 Category: ${category} (${categoryNotes.length} notes)`);
        console.log(`   ${'┄'.repeat(40)}`);
        
        categoryNotes.slice(0, 5).forEach((note, idx) => {
          const preview = typeof note.value === 'string' 
            ? note.value.slice(0, 80) 
            : JSON.stringify(note.value).slice(0, 80);
          
          console.log(`   ${idx + 1}. Key: ${note.key}`);
          console.log(`      Preview: ${preview}${preview.length >= 80 ? '...' : ''}`);
          console.log(`      Tags: ${note.tags || 'none'}`);
          console.log(`      Updated: ${formatDate(note.updated_at)}`);
          console.log('');
        });
        
        if (categoryNotes.length > 5) {
          console.log(`      ... and ${categoryNotes.length - 5} more notes\n`);
        }
      }
      
    } catch (error) {
      console.log(`❌ Error loading instance ${instanceId}: ${error.message}`);
    }
  }
}

async function main() {
  const filterDomain = process.argv[2]; // optional domain filter
  
  console.log('🔍 DOMAIN-AWARE NOTES OVERVIEW');
  if (filterDomain) {
    console.log(`🎯 Filtered for domain: ${filterDomain}`);
  }
  console.log('═'.repeat(60));

  try {
    const cfg = loadConfig();
    const domains = cfg.domains || [];
    
    if (domains.length === 0) {
      console.log('❌ No domains configured');
      return;
    }

    for (const domain of domains) {
      // Skip if filtering and this domain doesn't match
      if (filterDomain && domain.name !== filterDomain) {
        continue;
      }
      if (!domain.enabled) {
        console.log(`\n⏸️  Domain ${domain.name} is disabled - skipping`);
        continue;
      }

      const notesInstances = domain.knowledge?.notes_instances || [];
      
      if (notesInstances.length === 0) {
        console.log(`\n📭 Domain ${domain.name} has no notes instances configured`);
        continue;
      }

      await showNotesForDomain(domain.name, notesInstances);
    }
    
    console.log('\n🎉 Overview completed!');
    console.log('\n💡 Usage examples:');
    console.log('   node src/cli/show-all-notes.mjs                    # show all domains');
    console.log('   node src/cli/show-all-notes.mjs smarthome         # show only smarthome');
    console.log('   node src/cli/show-all-notes.mjs kidsweb           # show only kidsweb');
    
  } catch (error) {
    console.error('❌ Fatal error:', error.message);
    process.exit(1);
  }
}

// Show help if --help is passed
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('🔍 DOMAIN-AWARE NOTES CLI VIEWER\n');
  console.log('Usage: node src/cli/show-all-notes.mjs [domain]\n');
  console.log('Arguments:');
  console.log('  domain    Optional domain filter (smarthome|kidsweb|network)');
  console.log('\nExamples:');
  console.log('  node src/cli/show-all-notes.mjs           # show all domains');  
  console.log('  node src/cli/show-all-notes.mjs smarthome # show only smarthome domain');
  process.exit(0);
}

main().catch(console.error);