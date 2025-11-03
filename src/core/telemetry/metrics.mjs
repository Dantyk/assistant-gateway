/**
 * Prometheus Metrics for Assistant Gateway
 * 
 * Tracks:
 * - Request counts (total, by action type)
 * - Error counts (by type)
 * - Request latency (histogram)
 * - Active adapters (gauge)
 * 
 * Usage:
 *   import { metrics, collectMetrics } from './core/telemetry/metrics.mjs';
 *   
 *   // Increment counter
 *   metrics.requests.inc({ action: 'execute', adapter: 'oh_home' });
 *   
 *   // Record latency
 *   const end = metrics.latency.startTimer({ route: '/api/command' });
 *   // ... do work ...
 *   end();
 *   
 *   // Export metrics
 *   const metricsText = await collectMetrics();
 */

// Simple in-memory metrics (no external dependencies)
// Compatible with Prometheus text format

import crypto from 'node:crypto';

// Anonymization helper (singleton config)
let anonymizationConfig = { enabled: false };

/**
 * Configure anonymization for metrics labels
 * @param {boolean} enabled - Whether to anonymize actor IDs
 */
export function configureAnonymization(enabled = false) {
  anonymizationConfig.enabled = enabled;
}

/**
 * Anonymize a value (hash if enabled)
 * @param {string} value - Value to anonymize
 * @returns {string} Original or hashed value
 */
export function anonymize(value) {
  if (!anonymizationConfig.enabled || !value) return value;
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
}

class Counter {
  constructor(name, help, labelNames = []) {
    this.name = name;
    this.help = help;
    this.labelNames = labelNames;
    this.values = new Map(); // Map<labelString, count>
  }

  inc(labels = {}, value = 1) {
    const key = this._labelKey(labels);
    const current = this.values.get(key) || 0;
    this.values.set(key, current + value);
  }

  _labelKey(labels) {
    if (this.labelNames.length === 0) return '';
    return this.labelNames.map(name => `${name}="${labels[name] || ''}"`).join(',');
  }

  toPrometheus() {
    let output = `# HELP ${this.name} ${this.help}\n`;
    output += `# TYPE ${this.name} counter\n`;
    
    if (this.values.size === 0) {
      output += `${this.name} 0\n`;
    } else {
      for (const [labels, value] of this.values.entries()) {
        const labelsStr = labels ? `{${labels}}` : '';
        output += `${this.name}${labelsStr} ${value}\n`;
      }
    }
    
    return output;
  }
}

class Histogram {
  constructor(name, help, labelNames = [], buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]) {
    this.name = name;
    this.help = help;
    this.labelNames = labelNames;
    this.buckets = buckets;
    
    // Map<labelString, { sum: number, count: number, buckets: Map<bucket, count> }>
    this.observations = new Map();
  }

  observe(labels = {}, value) {
    const key = this._labelKey(labels);
    let obs = this.observations.get(key);
    
    if (!obs) {
      obs = {
        sum: 0,
        count: 0,
        buckets: new Map(this.buckets.map(b => [b, 0]))
      };
      this.observations.set(key, obs);
    }
    
    obs.sum += value;
    obs.count += 1;
    
    // Increment bucket counters
    for (const bucket of this.buckets) {
      if (value <= bucket) {
        obs.buckets.set(bucket, obs.buckets.get(bucket) + 1);
      }
    }
  }

  startTimer(labels = {}) {
    const start = Date.now();
    return () => {
      const duration = (Date.now() - start) / 1000; // Convert to seconds
      this.observe(labels, duration);
    };
  }

  _labelKey(labels) {
    if (this.labelNames.length === 0) return '';
    return this.labelNames.map(name => `${name}="${labels[name] || ''}"`).join(',');
  }

  toPrometheus() {
    let output = `# HELP ${this.name} ${this.help}\n`;
    output += `# TYPE ${this.name} histogram\n`;
    
    for (const [labelStr, obs] of this.observations.entries()) {
      const baseLabels = labelStr ? `{${labelStr}}` : '';
      
      // Output buckets
      for (const [bucket, count] of obs.buckets.entries()) {
        const bucketLabels = labelStr 
          ? `{${labelStr},le="${bucket}"}` 
          : `{le="${bucket}"}`;
        output += `${this.name}_bucket${bucketLabels} ${count}\n`;
      }
      
      // +Inf bucket
      const infLabels = labelStr 
        ? `{${labelStr},le="+Inf"}` 
        : `{le="+Inf"}`;
      output += `${this.name}_bucket${infLabels} ${obs.count}\n`;
      
      // Sum and count
      output += `${this.name}_sum${baseLabels} ${obs.sum.toFixed(6)}\n`;
      output += `${this.name}_count${baseLabels} ${obs.count}\n`;
    }
    
    return output;
  }
}

class Gauge {
  constructor(name, help, labelNames = []) {
    this.name = name;
    this.help = help;
    this.labelNames = labelNames;
    this.values = new Map();
  }

  set(labels = {}, value) {
    const key = this._labelKey(labels);
    this.values.set(key, value);
  }

  inc(labels = {}, value = 1) {
    const key = this._labelKey(labels);
    const current = this.values.get(key) || 0;
    this.values.set(key, current + value);
  }

  dec(labels = {}, value = 1) {
    this.inc(labels, -value);
  }

  _labelKey(labels) {
    if (this.labelNames.length === 0) return '';
    return this.labelNames.map(name => `${name}="${labels[name] || ''}"`).join(',');
  }

  toPrometheus() {
    let output = `# HELP ${this.name} ${this.help}\n`;
    output += `# TYPE ${this.name} gauge\n`;
    
    if (this.values.size === 0) {
      output += `${this.name} 0\n`;
    } else {
      for (const [labels, value] of this.values.entries()) {
        const labelsStr = labels ? `{${labels}}` : '';
        output += `${this.name}${labelsStr} ${value}\n`;
      }
    }
    
    return output;
  }
}

// Define application metrics (singleton registry)
// This ensures the same metrics instance is used across all imports
export const metrics = {
  // Request counters
  requests: new Counter(
    'assistant_requests_total',
    'Total number of requests',
    ['action', 'adapter']
  ),
  
  // Error counter
  errors: new Counter(
    'assistant_errors_total',
    'Total number of errors',
    ['type']
  ),
  
  // Request latency histogram
  latency: new Histogram(
    'assistant_request_duration_seconds',
    'Request duration in seconds',
    ['route', 'method']
  ),
  
  // Active adapters gauge
  adapters: new Gauge(
    'assistant_active_adapters',
    'Number of active adapters',
    ['type']
  ),
  
  // Rate limiter gauge
  rateLimitTokens: new Gauge(
    'assistant_rate_limit_tokens',
    'Current rate limit tokens per actor',
    ['actor']
  ),
  
  // Planner LLM metrics
  plannerLlmCalls: new Counter(
    'planner_llm_calls_total',
    'Total LLM intent classification calls',
    ['status'] // success, error
  ),
  
  plannerLlmLatency: new Histogram(
    'planner_llm_latency_ms',
    'LLM intent classification latency in milliseconds',
    [],
    [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000] // ms buckets
  ),
  
  plannerLlmUsed: new Counter(
    'planner_llm_used_in_decision_total',
    'LLM intents actually used in routing decision',
    ['used'] // true, false
  ),
  
  // Circuit breaker metrics
  circuitOpen: new Counter(
    'assistant_circuit_open_total',
    'Total number of circuit breaker opens (prevents cascading failures)',
    ['instance', 'op']
  ),
  
  // ABAC policy denials
  policyDenied: new Counter(
    'assistant_policy_denied_total',
    'Total number of requests denied by ABAC policies',
    ['role', 'capability', 'reason']
  ),
  
  // ABAC confirmation required
  needConfirm: new Counter(
    'assistant_need_confirm_total',
    'Total number of requests requiring user confirmation',
    ['role', 'capability']
  )
};

// Export singleton registry for direct access
export const registry = metrics;

/**
 * Collect all metrics in Prometheus text format
 * @returns {string} Prometheus metrics output
 */
export function collectMetrics() {
  let output = '';
  
  for (const metric of Object.values(metrics)) {
    output += metric.toPrometheus();
    output += '\n';
  }
  
  return output;
}

/**
 * Reset all metrics (useful for testing)
 */
export function resetMetrics() {
  for (const metric of Object.values(metrics)) {
    if (metric instanceof Counter || metric instanceof Histogram || metric instanceof Gauge) {
      metric.values?.clear();
      metric.observations?.clear();
    }
  }
}

/**
 * Increment circuit breaker open counter
 * @param {string} instance - Instance ID
 * @param {string} op - Operation name
 */
export function incCircuitOpen(instance, op) {
  metrics.circuitOpen.inc({ instance, op });
}

/**
 * Increment ABAC policy denied counter
 * @param {string} role - User role
 * @param {string} capability - Requested capability
 * @param {string} reason - Denial reason
 */
export function incPolicyDenied(role, capability, reason) {
  metrics.policyDenied.inc({ role, capability, reason });
}

/**
 * Increment need confirmation counter
 * @param {string} role - User role
 * @param {string} capability - Requested capability
 */
export function incNeedConfirm(role, capability) {
  metrics.needConfirm.inc({ role, capability });
}
