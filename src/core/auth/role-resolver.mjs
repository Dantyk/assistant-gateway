// src/core/auth/role-resolver.mjs
// Role resolution z auth config

/**
 * Resolve user role from auth config
 * @param {Object} ctx - Context with actor, req, notesPlugin
 * @param {Object} authConfig - auth section from config
 * @returns {Promise<string>} Role (admin, parent, guest, kid)
 */
export async function resolveUserRole(ctx, authConfig) {
  if (!authConfig?.roles) {
    return 'guest'; // default fallback
  }

  const { actor, req, notesPlugin } = ctx;
  
  // Try each role in order (admin first, then parent, guest, kid)
  for (const roleDef of authConfig.roles) {
    const roleId = roleDef.id;
    const membersFrom = roleDef.members_from || [];
    
    for (const rule of membersFrom) {
      try {
        const match = await evaluateRule(rule, { actor, req, notesPlugin });
        if (match) {
          return roleId;
        }
      } catch (error) {
        console.warn(`[role-resolver] Failed to evaluate rule "${rule}":`, error.message);
      }
    }
  }
  
  return 'guest'; // default if no role matched
}

/**
 * Evaluate a single membership rule
 * @param {string} rule - Rule string (e.g. "header.X-User-ID in admins_list")
 * @param {Object} context - { actor, req, notesPlugin }
 * @returns {Promise<boolean>}
 */
async function evaluateRule(rule, context) {
  const { actor, req, notesPlugin } = context;
  
  // Rule: "header.X-User-ID in admins_list"
  if (rule.startsWith('header.')) {
    const match = rule.match(/^header\.([^\s]+)\s+in\s+([^\s]+)$/);
    if (match) {
      const [, headerName, listName] = match;
      const headerValue = req?.headers?.[headerName.toLowerCase()];
      console.log(`[role-resolver] Checking header rule: ${headerName}=${headerValue}, list=${listName}`);
      if (!headerValue) return false;
      
      // Load list from notes
      const admins = await loadList(listName, notesPlugin);
      console.log(`[role-resolver] Loaded list "${listName}":`, admins);
      const result = admins.includes(String(headerValue));
      console.log(`[role-resolver] Header check result: ${result}`);
      return result;
    }
  }
  
  // Rule: "cookie.user_id in admins_list"
  if (rule.startsWith('cookie.')) {
    const match = rule.match(/^cookie\.([^\s]+)\s+in\s+([^\s]+)$/);
    if (match) {
      const [, cookieName, listName] = match;
      const cookies = parseCookie(req?.headers?.cookie);
      const cookieValue = cookies[cookieName];
      if (!cookieValue) return false;
      
      // Load list from notes
      const admins = await loadList(listName, notesPlugin);
      return admins.includes(String(cookieValue));
    }
  }
  
  
  // Rule: "actor in admins_list" - Check resolved actor (from IP-SSO, cookie, etc.)
  if (rule.startsWith('actor ')) {
    const match = rule.match(/^actor\s+in\s+([^\s]+)$/);
    if (match) {
      const [, listName] = match;
      if (!actor || actor === 'unknown') return false;
      
      // Load list from notes
      const admins = await loadList(listName, notesPlugin);
      console.log(`[role-resolver] Checking actor "${actor}" in list "${listName}":`, admins);
      const result = admins.includes(String(actor));
      console.log(`[role-resolver] Actor check result: ${result}`);
      return result;
    }
  }
  // Rule: "global_notes.profile.${actor}.is_parent == true"
  if (rule.startsWith('global_notes.')) {
    const match = rule.match(/^global_notes\.(.+?)\s*==\s*(.+)$/);
    if (match) {
      let [, path, expectedValue] = match;
      
      // Replace ${actor} in path
      path = path.replace(/\$\{actor\}/g, actor || 'unknown');
      
      // Load value from notes
      const actualValue = await loadNotesValue(path, notesPlugin);
      
      // Parse expected value
      expectedValue = expectedValue.trim();
      if (expectedValue === 'true') expectedValue = true;
      if (expectedValue === 'false') expectedValue = false;
      
      return actualValue === expectedValue;
    }
  }
  
  // Rule: "ip in guest_cidr"
  if (rule.startsWith('ip ')) {
    const match = rule.match(/^ip\s+in\s+([^\s]+)$/);
    if (match) {
      const [, listName] = match;
      const ip = req?.ip || req?.connection?.remoteAddress || 'unknown';
      
      // Load CIDR list from notes
      const cidrList = await loadList(listName, notesPlugin);
      
      // Simple check: exact match or CIDR match
      for (const cidr of cidrList) {
        if (ip === cidr || ip.startsWith(cidr)) {
          return true;
        }
      }
      return false;
    }
  }
  
  return false;
}

/**
 * Load a list from global_notes
 * @param {string} listName - e.g. "admins_list"
 * @param {Object} notesPlugin
 * @returns {Promise<Array<string>>}
 */
async function loadList(listName, notesPlugin) {
  if (!notesPlugin?.operations?.note_get) {
    console.log(`[role-resolver] No note_get operation available`);
    return [];
  }
  
  console.log(`[role-resolver] Loading list: "${listName}"`);
  
  // Try direct key first (e.g. "admins_list")
  try {
    const result = await notesPlugin.operations.note_get({ 
      key: listName
    });
    
    console.log(`[role-resolver] Direct key result:`, JSON.stringify(result));
    
    // Handle result.record.value structure from notes plugin
    const value = result?.record?.value || result?.value;
    
    if (value && Array.isArray(value)) {
      return value;
    }
    
    // Try parsing as JSON if it's a string
    if (value && typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        console.log(`[role-resolver] Parsed JSON:`, parsed);
        if (Array.isArray(parsed)) return parsed;
      } catch (parseError) {
        console.log(`[role-resolver] JSON parse error:`, parseError.message);
      }
    }
  } catch (error) {
    console.log(`[role-resolver] Direct key error:`, error.message);
    // Try with lists. prefix if direct key failed
    try {
      const result = await notesPlugin.operations.note_get({ 
        key: `lists.${listName}` 
      });
      
      console.log(`[role-resolver] Prefixed key result:`, JSON.stringify(result));
      
      // Handle result.record.value structure from notes plugin
      const value = result?.record?.value || result?.value;
      
      if (value && Array.isArray(value)) {
        return value;
      }
      
      if (value && typeof value === 'string') {
        try {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed)) return parsed;
        } catch {}
      }
    } catch (error2) {
      console.warn(`[role-resolver] Failed to load list "${listName}":`, error2.message);
    }
  }
  
  return [];
}

/**
 * Load a value from global_notes
 * @param {string} path - e.g. "profile.lubo.is_parent"
 * @param {Object} notesPlugin
 * @returns {Promise<any>}
 */
async function loadNotesValue(path, notesPlugin) {
  if (!notesPlugin?.operations?.note_get) {
    return null;
  }
  
  try {
    const result = await notesPlugin.operations.note_get({ key: path });
    // Handle result.record.value structure from notes plugin
    return result?.record?.value ?? result?.value ?? null;
  } catch (error) {
    console.warn(`[role-resolver] Failed to load value "${path}":`, error.message);
    return null;
  }
}

/**
 * Parse cookie header
 * @param {string} cookieHeader
 * @returns {Object}
 */
function parseCookie(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  
  cookieHeader.split(';').forEach(kv => {
    const i = kv.indexOf('=');
    if (i > -1) {
      const key = kv.slice(0, i).trim();
      const value = decodeURIComponent(kv.slice(i + 1));
      cookies[key] = value;
    }
  });
  
  return cookies;
}

export default { resolveUserRole };
