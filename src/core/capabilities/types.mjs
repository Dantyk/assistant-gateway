// src/core/capabilities/types.mjs
// Type definitions for capability-based routing

/**
 * Capability definition
 * @typedef {Object} Capability
 * @property {string} id - Unique capability ID (e.g., "lights.get", "wifi.config")
 * @property {string} description - Human-readable description
 * @property {string[]} examples - Example phrases that trigger this capability
 * @property {Object} [params] - Parameter schema (optional)
 * @property {string[]} [tags] - Tags for filtering/grouping
 */

/**
 * Profile definition
 * @typedef {Object} Profile
 * @property {string} id - Unique profile ID (e.g., "smarthome", "intranet")
 * @property {string} name - Display name
 * @property {string[]} [prefer_tags] - Preferred adapter tags (e.g., ["home", "cabin"])
 * @property {string} [default_adapter] - Default adapter ID to use
 * @property {string[]} [prompt_fragments] - Paths to prompt files to include
 * @property {Object} [acl_hints] - ACL hints for this profile
 * @property {string[]} [acl_hints.required_capabilities] - Required capabilities for this profile
 * @property {string} [fallback_profile] - Profile to fall back to (default: "global")
 */

/**
 * Adapter capability configuration
 * @typedef {Object} AdapterCapabilities
 * @property {Capability[]} provides - Capabilities this adapter provides
 * @property {string[]} [disables] - Base capabilities to disable
 * @property {string[]} [tags] - Adapter tags (e.g., ["home", "main-router"])
 */

/**
 * Plan result from Planner
 * @typedef {Object} PlanResult
 * @property {"execute"|"disambiguate"|"no_capability"} action
 * @property {string} [adapter] - Selected adapter ID
 * @property {string} [operation] - Operation to call
 * @property {Object} [args] - Arguments for the operation
 * @property {number} [confidence] - Confidence score (0-1)
 * @property {Object[]} [candidates] - All scored candidates (for disambiguation)
 * @property {string} [message] - Message for user (disambiguation or error)
 */

/**
 * Profile stack for fallback resolution
 * @typedef {Object} ProfileStack
 * @property {Profile} primary - Primary active profile
 * @property {Profile} global - Global fallback profile
 */

export const CapabilityTypes = {
  // Smart Home
  LIGHTS_GET: 'lights.get',
  LIGHTS_SET: 'lights.set',
  SCENES_GET: 'scenes.get',
  SCENES_SET: 'scenes.set',
  CLIMATE_GET: 'climate.get',
  CLIMATE_SET: 'climate.set',
  BLINDS_GET: 'blinds.get',
  BLINDS_SET: 'blinds.set',
  
  // Network/Firewall
  WIFI_GET: 'wifi.get',
  WIFI_SET: 'wifi.set',
  DHCP_GET: 'dhcp.get',
  DHCP_SET: 'dhcp.set',
  FIREWALL_GET: 'firewall.get',
  FIREWALL_SET: 'firewall.set',
  DEVICES_LIST: 'devices.list',
  DEVICE_BLOCK: 'device.block',
  
  // Notes/Memory
  NOTE_GET: 'note.get',
  NOTE_SET: 'note.set',
  NOTES_LIST: 'notes.list',
  NOTES_SEARCH: 'notes.search',
  NOTES_SEMANTIC_SEARCH: 'notes.semantic_search',
};

export default {
  CapabilityTypes,
};
