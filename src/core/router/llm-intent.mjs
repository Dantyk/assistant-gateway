// src/core/router/llm-intent.mjs
// LLM-based intent classification for capability routing

import OpenAI from 'openai';
import { redactUserInput } from '../telemetry/redact.mjs';
import { logger } from '../telemetry/logger.mjs';
import { metrics } from '../telemetry/metrics.mjs';

/**
 * Classify user intent using LLM
 * @param {Object} params
 * @param {string} params.input - User input text
 * @param {string} params.actor - User ID/actor
 * @param {string} params.role - User role (admin, parent, kid, guest)
 * @param {Object} params.profileStack - Profile stack with primary/global profiles
 * @param {Array} params.registry - Capability registry (filtered)
 * @param {Object} params.cfg - Configuration object
 * @returns {Promise<Object>} Classification result with intents, smalltalk, clarify
 */
export async function classifyIntent({ input, actor, role, profileStack, registry, cfg }) {
  const llmConfig = cfg.planner?.llm || {};
  const model = llmConfig.model || cfg.openai?.model || 'gpt-4o-mini';
  const temperature = llmConfig.temperature ?? 0.1;
  const maxTokens = llmConfig.max_tokens || 256;
  
  const startTime = Date.now();
  
  try {
    // Build compact capability catalogue
    const catalogue = buildCapabilityCatalogue(registry, llmConfig);
    
    // Debug: log catalogue to see what LLM gets
    console.log(`[LLM-Intent] Catalogue size: ${catalogue.length} capabilities`);
    console.log(`[LLM-Intent] All capability IDs in catalogue:`, catalogue.map(c => c.id).join(', '));
    
    const noteSetCap = catalogue.find(c => c.id === 'note.set');
    if (noteSetCap) {
      console.log(`[LLM-Intent] note.set examples:`, noteSetCap.examples);
    }
    const notesListCap = catalogue.find(c => c.id === 'notes.list');
    if (notesListCap) {
      console.log(`[LLM-Intent] notes.list examples:`, notesListCap.examples);
    } else {
      console.log(`[LLM-Intent] ⚠️ notes.list NOT FOUND in catalogue!`);
    }
    
    // System prompt: explain the gateway, provide JSON schema
    const systemPrompt = buildSystemPrompt(catalogue);
    
    // User prompt: just the input
    const userPrompt = input;
    
    // Call OpenAI API
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    
    const completion = await openai.chat.completions.create({
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      response_format: { type: 'json_object' } // Ensure JSON output
    });
    
    const responseText = completion.choices[0]?.message?.content || '{}';
    const latency = Date.now() - startTime;
    
    // DEBUG: Log raw LLM response
    console.log(`[LLM-Intent] Raw response for "${input}":`, responseText);
    
    // Track metrics
    metrics.plannerLlmCalls.inc({ status: 'success' });
    metrics.plannerLlmLatency.observe({}, latency);
    
    // Parse JSON response
    let result;
    try {
      result = JSON.parse(responseText);
    } catch (parseError) {
      logger.warn('LLM intent parse error', { 
        actor, 
        role, 
        error: parseError.message,
        response_preview: responseText.substring(0, 100)
      });
      result = { intents: [], smalltalk: null, clarify: null };
    }
    
    // Normalize result structure
    const normalized = {
      intents: Array.isArray(result.intents) ? result.intents : [],
      smalltalk: result.smalltalk || null,
      clarify: result.clarify || null
    };
    
    // DEBUG: Log normalized result
    console.log(`[LLM-Intent] Normalized result:`, JSON.stringify(normalized, null, 2));
    
    // Log PII-safe telemetry
    logger.debug('LLM intent classified', {
      actor,
      role,
      input_preview: redactUserInput(input).substring(0, 50),
      intent_count: normalized.intents.length,
      top_capability: normalized.intents[0]?.capabilityId || null,
      top_confidence: normalized.intents[0]?.confidence || null,
      smalltalk_type: normalized.smalltalk?.type || null,
      latency_ms: latency
    });
    
    return normalized;
    
  } catch (error) {
    const latency = Date.now() - startTime;
    
    // Track error metrics
    metrics.plannerLlmCalls.inc({ status: 'error' });
    metrics.plannerLlmLatency.observe({}, latency);
    
    logger.error('LLM intent classification failed', {
      actor,
      role,
      error: error.message,
      latency_ms: latency
    });
    
    // Return empty result on error
    return {
      intents: [],
      smalltalk: null,
      clarify: null
    };
  }
}

/**
 * Build compact capability catalogue for LLM
 * @param {Array} registry - Full capability registry
 * @param {Object} llmConfig - LLM configuration
 * @returns {Array} Compact catalogue
 */
function buildCapabilityCatalogue(registry, llmConfig) {
  const maxCapabilities = llmConfig.max_capabilities || 40;
  
  console.log(`[LLM-Intent] Registry total size: ${registry.length}, taking first ${maxCapabilities}`);
  
  // Debug: log first item to see structure
  if (registry.length > 0) {
    console.log(`[LLM-Intent] Registry sample (first item):`, JSON.stringify(registry[0], null, 2));
  }
  
  // Extract capabilities with descriptions
  const capabilities = registry.slice(0, maxCapabilities).map(item => ({
    id: item.capabilityId || item.id,
    description: item.description || item.capabilityId || item.id,
    examples: item.examples?.slice(0, 3) || [],
    adapterIds: item.adapterIds || []
  }));
  
  return capabilities;
}

/**
 * Build system prompt for LLM intent classification
 * @param {Array} catalogue - Capability catalogue
 * @returns {string} System prompt
 */
function buildSystemPrompt(catalogue) {
  const catalogueText = catalogue.map(cap => {
    const examplesText = cap.examples.length > 0 
      ? ` (napr.: ${cap.examples.join(', ')})` 
      : '';
    return `- ${cap.id}: ${cap.description}${examplesText}`;
  }).join('\n');
  
  return `You are an intent classifier for a smart home and intranet assistant gateway.

**Available capabilities:**
${catalogueText}

**Your task:**
Analyze the user input and return a JSON object with:
1. "intents": array of detected intents, each with:
   - "capabilityId": EXACTLY one of the capability IDs from the list above (e.g., "kids.report", "lights.set")
   - "confidence": 0.0 to 1.0 (how confident you are)
   - "adapterHints": optional array of adapter IDs if you can infer preference
   - "args": optional object with extracted parameters (e.g., {"room": "obývačka", "state": "on"})
   - "profileHint": optional string ("smarthome" | "intranet" | "global" | null)
   
2. "smalltalk": object with "type" if this is smalltalk:
   - "greet": greetings (ahoj, dobrý deň, hello)
   - "thanks": thank you messages (ďakujem, thanks)
   - "goodbye": farewells (dovidenia, bye)
   - null if not smalltalk
   
3. "clarify": object with "question" and "options" array if input is ambiguous, or null

**CRITICAL RULES:**
- Return ONLY valid JSON, no explanations
- capabilityId MUST be EXACTLY one of the IDs from the available capabilities list above
- DO NOT invent new capability IDs - only use the exact IDs provided
- If no capability matches, return empty intents array
- Confidence should reflect match quality (exact match = 0.9+, fuzzy = 0.5-0.8, weak = 0.3-0.5)
- For greetings/smalltalk, set intents to empty array
- Be conservative: if unsure, lower confidence or use clarify

**CAPABILITY ID FORMAT - CRITICAL:**
Use EXACT capability IDs from the catalogue. Common mistakes to AVOID:
- ❌ "list.connected.devices" → ✅ "devices.list"
- ❌ "device.list" → ✅ "devices.list"
- ❌ "get.devices" → ✅ "devices.list"
- ❌ "set.wifi.password" → ✅ "wifi.set"
- ❌ "lights.turn.on" → ✅ "lights.set"
- User says "zoznam zariadení" → use "devices.list" (NOT "list.connected.devices")
- User says "zmeň heslo wifi" → use "wifi.set" (NOT "set.wifi.password")
- User says "zapni svetlo" → use "lights.set" (NOT "lights.turn.on")

**Example outputs:**

Example 1 - Smart home command:
{
  "intents": [
    {
      "capabilityId": "lights.set",
      "confidence": 0.85,
      "args": {"room": "obývačka", "state": "on"},
      "profileHint": "smarthome"
    }
  ],
  "smalltalk": null,
  "clarify": null
}

Example 2 - Network command (user: "pre kidsweb ukáž zoznam zariadení"):
{
  "intents": [
    {
      "capabilityId": "devices.list",
      "confidence": 0.95,
      "args": {},
      "adapterHints": ["kidsweb"],
      "profileHint": "intranet"
    }
  ],
  "smalltalk": null,
  "clarify": null
}

Example 3 - WiFi configuration:
{
  "intents": [
    {
      "capabilityId": "wifi.set",
      "confidence": 0.9,
      "args": {"parameter": "password"},
      "profileHint": "intranet"
    }
  ],
  "smalltalk": null,
  "clarify": null
}

Example 4 - Notes listing (user: "zoznam poznamok" or "zoznam poznámok"):
{
  "intents": [
    {
      "capabilityId": "notes.list",
      "confidence": 0.95,
      "args": {},
      "profileHint": "global"
    }
  ],
  "smalltalk": null,
  "clarify": null
}`;
}
