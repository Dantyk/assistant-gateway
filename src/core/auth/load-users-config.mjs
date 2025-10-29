/**
 * Load users configuration from external YAML file
 * Merges external user config with main assistant.yaml auth section
 */

import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

/**
 * Load and merge user configuration
 * 
 * @param {Object} authConfig - Auth section from assistant.yaml
 * @param {string} [baseDir] - Base directory for resolving relative paths (default: process.cwd())
 * @returns {Promise<Object>} - Merged auth configuration with user data
 */
export async function loadUsersConfig(authConfig, baseDir = process.cwd()) {
  // If no external config specified, return authConfig as-is
  if (!authConfig?.users_config) {
    return authConfig;
  }
  
  const configPath = path.resolve(baseDir, authConfig.users_config);
  
  if (!fs.existsSync(configPath)) {
    console.warn(`[auth] Users config file not found: ${configPath}`);
    return authConfig;
  }
  
  try {
    const fileContent = fs.readFileSync(configPath, 'utf8');
    const usersData = yaml.load(fileContent);
    
    // Merge external user data into auth config
    const merged = {
      ...authConfig,
      ip_to_user_map: usersData.ip_to_user_map || authConfig.ip_to_user_map || {},
      ip_cidr_to_user: usersData.ip_cidr_to_user || authConfig.ip_cidr_to_user || [],
      roles: usersData.roles || authConfig.roles || [],
      users: usersData.users || [],
      admins_list: usersData.admins_list || [],
      guest_cidr: usersData.guest_cidr || []
    };
    
    console.log(`[auth] Loaded users config from: ${configPath}`);
    console.log(`[auth] Users: ${merged.users?.length || 0}, Roles: ${merged.roles?.length || 0}`);
    
    return merged;
  } catch (error) {
    console.error(`[auth] Failed to load users config from ${configPath}:`, error.message);
    return authConfig;
  }
}

export default loadUsersConfig;
