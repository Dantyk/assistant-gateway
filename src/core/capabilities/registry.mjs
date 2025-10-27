// src/core/capabilities/registry.mjs
// Capability registry helpers for LLM intent classification

import { isCapabilityAllowed } from '../../router/rbac.mjs';

/**
 * Build compact capability catalogue for LLM intent classification
 * Filters by ACL, profile tags, and limits to max_capabilities
 * 
 * @param {Object} params
 * @param {Array} params.registry - Full capability registry from adapters
 * @param {Object} params.profileStack - Profile stack with primary/global profiles
 * @param {string} params.role - User role (admin, parent, kid, guest)
 * @param {Object} params.cfg - Configuration object
 * @returns {Object} { capabilities: Array<{id, description, examples, adapterIds}> }
 */
export function buildCapabilityCatalogue({ registry, profileStack, role, cfg }) {
  const llmConfig = cfg.planner?.llm || {};
  const maxCapabilities = llmConfig.max_capabilities || 40;
  const preferProfileTags = llmConfig.prefer_profile_tags !== false;
  const onlyAclAllowed = llmConfig.only_acl_allowed !== false;
  
  let filtered = registry;
  
  // 1) Filter by ACL if enabled
  if (onlyAclAllowed) {
    filtered = filtered.filter(item => {
      return isCapabilityAllowed({ 
        role, 
        capabilityId: item.capabilityId, 
        cfg 
      });
    });
  }
  
  // 2) Filter by profile tags if enabled
  if (preferProfileTags && profileStack) {
    const preferTags = new Set();
    
    // Collect prefer_tags from profile stack
    if (profileStack.primary?.prefer_tags) {
      profileStack.primary.prefer_tags.forEach(tag => preferTags.add(tag));
    }
    if (profileStack.global?.prefer_tags) {
      profileStack.global.prefer_tags.forEach(tag => preferTags.add(tag));
    }
    
    // If we have prefer tags, prioritize items with matching tags
    if (preferTags.size > 0) {
      const withTags = filtered.filter(item => {
        const itemTags = item.tags || [];
        return itemTags.some(tag => preferTags.has(tag));
      });
      
      const withoutTags = filtered.filter(item => {
        const itemTags = item.tags || [];
        return !itemTags.some(tag => preferTags.has(tag));
      });
      
      // Prioritize tagged items, but include untagged if space allows
      filtered = [...withTags, ...withoutTags];
    }
  }
  
  // 3) Limit to max_capabilities
  const limited = filtered.slice(0, maxCapabilities);
  
  // 4) Build compact format
  const capabilities = limited.map(item => ({
    id: item.capabilityId,
    description: item.description || item.capabilityId,
    examples: item.examples?.slice(0, 3) || [],
    adapterIds: item.adapterIds || []
  }));
  
  return { capabilities };
}
