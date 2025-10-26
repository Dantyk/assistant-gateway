// src/core/capabilities/types.mjs
// Type definitions for capability-based routing

/**
 * Capability ID type - relaxed to allow adapter-specific extras
 * @typedef {string} CapabilityId
 * 
 * Adapters can define custom capabilities beyond the base set.
 * Use recommended constants below for common capabilities, but runtime
 * accepts any string to allow flexibility.
 */

/**
 * Capability definition
 * @typedef {Object} Capability
 * @property {CapabilityId} id - Unique capability ID (e.g., "lights.get", "wifi.config")
 * @property {string} description - Human-readable description
 * @property {string[]} examples - Example phrases that trigger this capability
 * @property {string} [operation] - Adapter operation to call (e.g., "hab_send_command")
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

/**
 * Recommended capability ID constants (helpers, not restrictive)
 * Adapters can use these or define custom IDs as strings.
 */
export const CAP = {
  // Smart Home - Lights
  LIGHTS_GET: 'lights.get',
  LIGHTS_SET: 'lights.set',
  LIGHTS_CONTROL: 'lights.control',
  
  // Smart Home - Scenes
  SCENES_GET: 'scenes.get',
  SCENES_SET: 'scenes.set',
  SCENES_ACTIVATE: 'scenes.activate',
  
  // Smart Home - Climate
  CLIMATE_GET: 'climate.get',
  CLIMATE_SET: 'climate.set',
  HEATING_CONTROL: 'heating.control',
  
  // Smart Home - Blinds
  BLINDS_GET: 'blinds.get',
  BLINDS_SET: 'blinds.set',
  BLINDS_CONTROL: 'blinds.control',
  
  // Smart Home - Switches
  SWITCH_CONTROL: 'switch.control',
  
  // Smart Home - Presence
  PRESENCE_DETECT: 'presence.detect',
  
  // Smart Home - Camera
  CAMERA_SNAPSHOT: 'camera.snapshot',
  
  // Smart Home - Items (generic)
  ITEM_QUERY: 'item.query',
  
  // Network - WiFi
  WIFI_GET: 'wifi.get',
  WIFI_SET: 'wifi.set',
  WIFI_PASSWORD_CHANGE: 'wifi.password_change',
  
  // Network - DHCP
  DHCP_GET: 'dhcp.get',
  DHCP_SET: 'dhcp.set',
  DHCP_MANAGE: 'dhcp.manage',
  
  // Network - Firewall
  FIREWALL_GET: 'firewall.get',
  FIREWALL_SET: 'firewall.set',
  FIREWALL_RULE: 'firewall.rule',
  
  // Network - Devices
  DEVICES_LIST: 'devices.list',
  DEVICE_BLOCK: 'device.block',
  
  // Network - Quota
  QUOTA_MANAGE: 'quota.manage',
  
  // Network - WAN
  WAN_STATUS: 'wan.status',
  
  // Network - VPN
  VPN_STATUS: 'vpn.status',
  
  // Notes/Memory
  NOTE_GET: 'note.get',
  NOTE_SET: 'note.set',
  NOTE_CREATE: 'note.create',
  NOTE_UPDATE: 'note.update',
  NOTE_DELETE: 'note.delete',
  NOTES_LIST: 'notes.list',
  NOTES_SEARCH: 'notes.search',
  NOTES_SEMANTIC_SEARCH: 'notes.semantic_search',
  NOTE_REINDEX: 'note.reindex',
};

// Deprecated: Use CAP instead
export const CapabilityTypes = CAP;

/**
 * Type guard to check if a value is a valid capability object
 * @param {*} cap - Value to check
 * @returns {boolean}
 */
export function isCapability(cap) {
  return (
    cap &&
    typeof cap === 'object' &&
    typeof cap.id === 'string' &&
    cap.id.length > 0 &&
    typeof cap.description === 'string' &&
    Array.isArray(cap.examples)
  );
}

/**
 * Validate getCapabilities() return value
 * @param {*} capabilities - Return value from adapter.getCapabilities()
 * @returns {boolean}
 */
export function validateCapabilitiesArray(capabilities) {
  if (!Array.isArray(capabilities)) return false;
  return capabilities.every(isCapability);
}

export default {
  CAP,
  CapabilityTypes, // deprecated
  isCapability,
  validateCapabilitiesArray,
};
