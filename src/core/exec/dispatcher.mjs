// @ts-check
// src/core/exec/dispatcher.mjs

/**
 * @typedef {Object} RequestContext
 * @property {string} requestId - Unique request identifier
 * @property {string} [actor] - User ID
 * @property {string} [role] - User role (admin|parent|kid|guest)
 * @property {string} [ip] - Client IP address
 * @property {Record<string, any>} [meta] - Additional metadata
 */

/**
 * @typedef {Object} CapabilityRequest
 * @property {string} plugin - Plugin name
 * @property {string} instance - Instance ID
 * @property {string} op - Operation name
 * @property {any} args - Operation arguments
 * @property {string} [capability] - Full capability name (plugin.operation)
 * @property {string} [actor] - User ID
 * @property {string} [role] - User role
 * @property {string} [ip] - Client IP
 * @property {boolean} [confirmed] - User confirmed action (for require_confirm)
 * @property {string} [correlationId] - Request correlation ID
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { trace } from '@opentelemetry/api';
import YAML from 'yaml';

import { expandEnvInObject } from '../loader.mjs';
import { plan } from '../router/planner.mjs';
import { redact } from '../telemetry/redact.mjs';
import { ensureAdapter } from '../contracts/adapter.mjs';
import { 
  canCall, 
  onSuccess, 
  onFailure,
  getKey
} from '../resilience/circuit.mjs';
import { evalPolicies } from '../policy/abac.mjs';
import { incCircuitOpen, incPolicyDenied, incNeedConfirm } from '../telemetry/metrics.mjs';
import { runAdapter, configurePool } from './worker-runner.mjs';
import { Errors } from '../errors/app-error.mjs';
import { getCapability, listCapabilities } from '../plugins/registry.mjs';
import { putPending } from '../confirm/pending-store.mjs';
import * as openhab from '../../plugins/openhab/openhab-adapter.mjs';
import * as openwrt from '../../plugins/openwrt/openwrt-adapter.mjs';
import * as kidsweb from '../../instances/kidsweb/kidsweb-adapter.mjs';
import * as notes from '../../plugins/notes/notes-adapter.mjs';

/** @type {Record<string, any>} */
const ADAPTERS = {
  openhab,
  openwrt,
  kidsweb,
  notes,
};

/** @type {Record<string, {id: string, type: string, path: string, config: any, adapter: any}>} */
const REGISTRY = {
  // instanceId -> { id, type, path, config, adapter }
};

/**
 * Read instance configuration from YAML file
 * @param {string} instanceId - Instance identifier
 * @returns {any} Parsed and expanded configuration
 */
function readInstanceConfig(instanceId) {
  // NEW: Configs are now in config/instances/{instanceId}.yaml
  const cfgFile = path.resolve(process.cwd(), `config/instances/${instanceId}.yaml`);
  if (!fs.existsSync(cfgFile)) throw new Error(`Missing instance config: ${cfgFile}`);
  const txt = fs.readFileSync(cfgFile, 'utf8');
  const cfg = YAML.parse(txt) || {};
  return expandEnvInObject(cfg); // Expand ENV variables
}

/**
 * Initialize dispatcher and load all adapters
 * @param {any} globalCfg - Global configuration object
 * @param {{onlyInstances?: string[]}} [opts] - Optional filters
 * @returns {Promise<void>}
 */
export async function initDispatcher(globalCfg, opts = {}) {
  const only = opts.onlyInstances ? new Set([...opts.onlyInstances]) : null;
  
  // Use adapters if available, fallback to instances for backward compatibility
  const sources = globalCfg.adapters || globalCfg.instances || [];
  
  for (const p of sources) {
    if (!p?.id || !p?.type) continue;
    if (only && !only.has(p.id)) continue;

    // NEW: Use driver from instance config, fallback to type
    const instCfg = readInstanceConfig(p.id);
    const driverName = instCfg.driver || p.type;
    const adapter = ADAPTERS[driverName];
    if (!adapter) continue; // neznámy typ
    
    // Validate adapter contract
    try {
      ensureAdapter(adapter, driverName);
    } catch (err) {
      const error = /** @type {Error} */ (err);
      console.error(`[dispatcher] Adapter validation failed for ${driverName}:`, error.message);
      continue;
    }
    
    // Call adapter init() hook
    try {
      await adapter.init(p.id, instCfg);
    } catch (err) {
      const error = /** @type {Error} */ (err);
      console.error(`[dispatcher] Adapter init failed for ${p.id}:`, error.message);
    }

    // NEW: Data/secrets paths now in data/instances and secrets/instances
    const basePath = process.cwd();
    REGISTRY[p.id] = {
      id: p.id,
      type: driverName,
      path: basePath, // root path, adapters resolve specific paths
      config: instCfg,
      adapter,
    };
  }
  
  // Expose REGISTRY on global for access from other modules
  (/** @type {any} */ (global)).REGISTRY = REGISTRY;
}

/**
 * Check if operation is allowed by instance config
 * @param {any} instanceCfg - Instance configuration
 * @param {string} op - Operation name
 * @returns {boolean}
 */
function assertOpAllowed(instanceCfg, op) {
  const ops = instanceCfg?.ops || {};
  const allowed = new Set([
    ...Object.keys(ops.get || {}),
    ...Object.keys(ops.set || {}),
  ]);
  // NOTES adapter má univerzálne defaulty, ak ops nie je definované
  if (!allowed.size) return true;
  return allowed.has(op);
}

/**
 * Execute a tool call by first consulting Planner (capability-based routing).
 * Handles 4 action types: execute, forbidden, no_capability, disambiguate.
 *
 * @param {object} params
 * @param {string} params.text - User input
 * @param {string} params.user - User ID/actor
 * @param {string} [params.role] - User role (optional, will be resolved if not provided)
 * @param {object} params.globalCfg - Global config
 * @returns {Promise<object>} Execution result or error
 */
export async function dispatchViaPlan({ text, user, role, globalCfg }) {
  const planResult = /** @type {any} */ (await plan({ 
    text, 
    user, 
    context: { cfg: globalCfg, role } 
  }));

  switch (planResult.action) {
    case 'execute': {
      // Extract from candidate (not from top-level planResult)
      const candidate = /** @type {any} */ (planResult.selectedCandidate || planResult);
      const plugin = candidate.pluginType || planResult.plugin;
      const instance = candidate.adapterId || planResult.selectedAdapterId;
      const op = candidate.capability?.operation || planResult.operation;
      const args = candidate.args || planResult.args;
      const capabilityId = candidate.capabilityId || planResult.capabilityId;
      
      // Defensive check: ensure we have all required fields
      if (!plugin || !instance || !op) {
        console.error('[dispatcher] Incomplete tool call:', { plugin, instance, op, candidate, planResult });
        throw new Error(`dispatch: incomplete tool call (plugin=${plugin}, instance=${instance}, op=${op})`);
      }
      
      // Confirmation gate: check if this capability requires explicit confirmation
      const globalConfig = /** @type {any} */ (globalCfg);
      const confirmationCfg = globalConfig.planner?.confirmation;
      const requiresConfirmation = confirmationCfg?.enabled && 
        Array.isArray(confirmationCfg.requiredFor) &&
        confirmationCfg.requiredFor.includes(capabilityId);
      
      if (requiresConfirmation && !args?.confirm) {
        console.log(`⚠️  [CONFIRMATION] Risky operation "${capabilityId}" requires confirmation`);
        return {
          ok: false,
          action: 'ask_confirmation',
          message: `Táto akcia je riziková (${capabilityId}). Naozaj to chceš urobiť? Odpoveď "áno, potvrdzujem" pre pokračovanie.`,
          capabilityId,
          adapterId: instance,
          httpStatus: 412,  // 412 Precondition Failed - requires confirmation
        };
      }
      
      // Dry-run mode: return mock response without execution
      if (globalConfig.features?.dry_run) {
        console.log(`🧪 [DRY-RUN] Would execute: ${plugin}.${op} on ${instance}`);
        return {
          ok: true,
          dry_run: true,
          message: `[DRY-RUN] Plánované: ${op} na ${instance} (plugin: ${plugin})`,
          plan: {
            adapterId: instance,
            plugin,
            operation: op,
            args,
            confidence: planResult.confidence
          },
          httpStatus: 200,
        };
      }
      
      return await dispatchToolCall({
        plugin,
        instance,
        op,
        args: args || {},
        capability: capabilityId || undefined,
      }, globalCfg);
    }

    case 'forbidden': {
      const { capabilityId } = planResult;
      const userRole = (/** @type {any} */ (planResult.user))?.role || role || 'unknown';
      return {
        ok: false,
        error: `Nemáš oprávnenie na túto akciu (${capabilityId || 'unknown capability'}). Tvoja rola: ${userRole}`,
        httpStatus: 403,
      };
    }

    case 'answer': {
      // Smalltalk/direct answer without tool execution
      const message = /** @type {any} */ (planResult).message;
      return {
        ok: true,
        data: message || 'Ahoj!',
        httpStatus: 200,
      };
    }

    case 'clarify': {
      // Ask for clarification with suggestions
      const message = /** @type {any} */ (planResult).message;
      const suggestions = /** @type {any} */ (planResult).suggestions;
      return {
        ok: false,
        action: 'clarify',
        message: message || 'S čím chceš pomôcť?',
        suggestions: suggestions || [],
        httpStatus: 300,
      };
    }

    case 'no_capability': {
      const { capabilityId } = planResult;
      return {
        ok: false,
        error: capabilityId 
          ? `Žiadny dostupný adaptér pre schopnosť: ${capabilityId}`
          : 'Neviem určiť, čo máte na mysli. Skúste inú formuláciu.',
        httpStatus: 404,
      };
    }

    case 'disambiguate': {
      const options = /** @type {any} */ (planResult).options;
      const optionsList = (options || []).slice(0, 3).map((/** @type {any} */ opt) => {
        const label = opt.label || opt.adapterId;
        const confidence = Math.round(opt.confidence * 100);
        const tags = opt.tags && opt.tags.length > 0 ? ` [${opt.tags.join(', ')}]` : '';
        return `${label}${tags} (${confidence}%)`;
      }).join(', ');
      
      return {
        ok: false,
        action: 'ask_user',
        message: planResult.reason || `Môže ísť o viac možností: ${optionsList}. Ktorú si myslíš?`,
        options: options,
        httpStatus: 300,
      };
    }

    default:
      return {
        ok: false,
        error: `Neznáma akcia z planner: ${planResult.action}`,
        httpStatus: 500,
      };
  }
}

/**
 * Execute a tool call directly (without Planner).
 * For backward compatibility or when instance is explicitly specified.
 * @param {any} args - Tool call arguments { plugin, instance, op, args, actor, role, ip, capability, correlationId, _internal }
 * @param {any} globalCfg - Global configuration
 * @returns {Promise<any>} Result object
 */
export async function dispatchToolCall(args, globalCfg) {
  const span = trace.getTracer('agw').startSpan('dispatch');
  try {
    return await _dispatchToolCall(args, globalCfg);
  } finally { span.end(); }
}

/**
 * @param {any} args
 * @param {any} globalCfg
 * @returns {Promise<any>}
 */
async function _dispatchToolCall(args, globalCfg) {
  const { plugin, instance, op, args: opArgs, actor, role, ip, capability, correlationId, confirmed, _internal } = args || {};
  
  if (!plugin || !instance || !op) {
    throw Errors.BadRequest('Missing required fields: plugin, instance, op');
  }

  const reg = REGISTRY[instance];
  if (!reg) {
    throw Errors.InstanceNotFound(instance);
  }
  
  if (reg.type !== plugin) {
    throw Errors.BadRequest(`Plugin mismatch: expected ${reg.type}, got ${plugin}`);
  }

  // Plugin capability check (default-deny: unknown capabilities rejected before ABAC)
  // Note: This only validates plugin capabilities, not adapter capabilities
  // Adapter capabilities are validated by the adapter's own getCapabilities() check
  if (capability) {
    const capabilityDef = getCapability(capability);
    if (capabilityDef) {
      // Found in plugin registry - log for tracing
      const def = /** @type {any} */ (capabilityDef);
      console.log(`[dispatcher] Capability "${capability}" provided by plugin ${def.plugin}@${def.version}`);
    } else {
      // Not in plugin registry - might be an adapter capability
      // Validate that the adapter supports this capability
      if (reg.adapter?.getCapabilities) {
        try {
          const adapterCaps = await reg.adapter.getCapabilities(reg.config);
          const hasCapability = adapterCaps.some((/** @type {any} */ c) => c.id === capability);
          if (hasCapability) {
            console.log(`[dispatcher] Capability "${capability}" provided by adapter ${instance} (${reg.type})`);
          } else {
            // Capability not found in adapter either - reject
            const adapterCapIds = adapterCaps.map((/** @type {any} */ c) => c.id).join(', ');
            throw Errors.UnknownCapability(
              `Unknown capability: "${capability}". Adapter ${instance} provides: ${adapterCapIds}`
            );
          }
        } catch (err) {
          // If getCapabilities fails, log warning but allow (rely on ABAC)
          const error = /** @type {Error} */ (err);
          console.warn(`[dispatcher] Could not validate capability "${capability}" for adapter ${instance}:`, error.message);
        }
      } else {
        // Adapter doesn't expose getCapabilities - log warning but allow (rely on ABAC)
        console.warn(`[dispatcher] Adapter ${instance} does not expose getCapabilities(), skipping capability validation`);
      }
    }
  }

  // ABAC Policy enforcement (if configured)
  // Skip policy check for internal calls (e.g., memory store operations)
  if (!_internal && globalCfg.policies && globalCfg.policies.length > 0) {
    const policyCtx = {
      actor: actor || 'unknown',
      role: role || 'guest',
      instanceId: instance,
      capability: capability || op, // fallback to op if no capability
      ip: ip || '0.0.0.0',
      confirmed: confirmed === true,
      now: new Date()
    };
    
    const policyResult = evalPolicies(globalCfg.policies, policyCtx);
    
    // Handle need_confirm obligation
    if (policyResult.need_confirm) {
      const capabilityStr = /** @type {string} */ (policyCtx.capability || op);
      incNeedConfirm(role || 'unknown', capabilityStr);
      
      // Generate requestId and store pending confirmation
      const requestId = correlationId || randomUUID();
      
      // Sanitize args: remove any fields that might contain secrets
      const sanitizedArgs = { ...opArgs };
      const sensitiveKeys = ['password', 'secret', 'token', 'key', 'apiKey', 'apiSecret', 'passphrase'];
      for (const key of sensitiveKeys) {
        if (key in sanitizedArgs) {
          sanitizedArgs[key] = '[REDACTED]';
        }
      }
      
      // Store pending payload (no secrets, TTL 2 minutes)
      putPending(requestId, {
        capability: capabilityStr,
        args: { plugin, instance, op, args: sanitizedArgs, capability },
        ctx: { actor, role, ip },
        correlationId: requestId
      });
      
      const errorDetails = { ...policyResult.details, requestId };
      throw Errors.NeedConfirmation(capabilityStr, errorDetails);
    }
    
    // Handle policy denial
    if (!policyResult.ok) {
      const capabilityStr = /** @type {string} */ (policyCtx.capability || op);
      incPolicyDenied(role || 'unknown', capabilityStr, policyResult.reason || 'denied');
      throw Errors.PolicyDenied(capabilityStr, policyResult.reason, policyResult.details);
    }
  }

  if (!assertOpAllowed(reg.config, op)) {
    const ops = reg.config?.ops || {};
    const allowed = [
      ...Object.keys(ops.get || {}),
      ...Object.keys(ops.set || {}),
    ];
    throw Errors.OperationNotAllowed(op, instance, allowed);
  }

  // Circuit breaker check (skip for internal calls)
  if (!_internal) {
    const circuitKey = getKey(instance, op);
    if (!canCall(circuitKey)) {
      incCircuitOpen(instance, op);
      throw Errors.TemporaryUnavailable(instance, op, 'circuit_open');
    }
  }

  // Build adapter context
  const ctx = {
    instanceId: reg.id,
    instancePath: reg.path,
    instanceConfig: reg.config,
    op,
    args: opArgs || {},
    globalCfg,
    correlationId: correlationId || 'unknown',
  };

  // Determine if adapter should run in worker thread
  const useWorker = (reg.type === 'openwrt' || reg.type === 'kidsweb') || reg.config.worker?.enabled;

  const circuitKey = getKey(instance, op);
  const breakerCfg = globalCfg.workers?.breaker || {};

  try {
    let out;
    
    if (useWorker) {
      // Route through worker pool for process isolation
      const modulePath = reg.type === 'kidsweb' 
        ? `./src/instances/kidsweb/kidsweb-adapter.mjs`
        : `./src/plugins/${reg.type}/${reg.type}-adapter.mjs`;
      
      // Read worker config from global config with fallbacks
      const workerCfg = globalCfg.workers || {};
      const workerOpts = {
        concurrency: reg.config.worker?.concurrency || 2,
        timeoutMs: workerCfg.timeoutMs || reg.config.worker?.timeout_ms || 15000,
        resourceLimits: workerCfg.resourceLimits ? {
          maxOldGenerationSizeMb: workerCfg.resourceLimits.maxOldGenerationSizeMb || 128,
          maxYoungGenerationSizeMb: workerCfg.resourceLimits.maxYoungGenerationSizeMb || 64,
          stackSizeMb: workerCfg.resourceLimits.stackSizeMb || 4,
        } : {},
      };
      
      // Ensure pool is configured
      configurePool(reg.id, workerOpts);
      
      // Execute in worker
      const result = /** @type {any} */ (await runAdapter(reg.id, modulePath, { ctx }, workerOpts));
      
      if (!result.ok) {
        const err = /** @type {any} */ (result.error || {});
        console.error('[dispatcher] Worker failed:', redact(err.message || 'unknown'));
        
        // Convert worker errors to AppError
        if (err.code === 'TIMEOUT') {
          throw Errors.Timeout(`Worker timeout after ${workerOpts.timeoutMs}ms`, {
            instanceId: instance,
            op,
          });
        }
        
        throw Errors.AdapterError(instance, op, err.message || 'Worker execution failed', err);
      }
      
      out = result.result;
    } else {
      // Direct execution in main thread
      out = await reg.adapter.handle(ctx);
    }
    
    // Circuit breaker: record success
    if (!_internal) {
      onSuccess(circuitKey);
    }
    
    return out;
  } catch (e) {
    const error = /** @type {any} */ (e);
    
    // Circuit breaker: record failure
    if (!_internal) {
      onFailure(circuitKey, breakerCfg);
    }
    
    // Re-throw AppError as-is
    if (error.name === 'AppError') {
      throw error;
    }
    
    // Wrap other errors
    const errorMessage = String(error?.message || error);
    console.error('[dispatcher] Tool call failed:', redact(errorMessage));
    throw Errors.AdapterError(instance, op, errorMessage, {}, error);
  }
}
