/**
 * Memory Summarizer - LLM-based rolling summaries for profile memory
 * 
 * Produces compact summaries of event history to maintain long-term context
 * while keeping token count manageable.
 */

import OpenAI from 'openai';

/**
 * Summarize events into durable facts, decisions, and open questions
 * @param {Array} events - Event objects with text/value field
 * @param {string} [model] - OpenAI model to use (default: gpt-4o-mini)
 * @param {number} [maxTokens] - Max tokens for summary (default: 400)
 * @returns {Promise<string>} Plain text summary
 */
export async function summarizeEvents(events, model = 'gpt-4o-mini', maxTokens = 400) {
  if (!events || events.length === 0) {
    return '';
  }
  
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  
  // Extract event texts
  const eventTexts = events.map((e, i) => {
    const text = e.value || e.text || String(e);
    return `${i + 1}. ${text}`;
  }).join('\n');
  
  const prompt = `You are a memory summarizer for a smart home assistant.

Given the following sequence of user interactions and system actions, produce a concise summary containing:
1. **Durable facts** - Important information to remember long-term
2. **Decisions made** - User preferences or settings changed
3. **Open questions** - Unresolved issues or pending actions

Keep the summary SHORT (max ${maxTokens} tokens) and FACTUAL. Avoid repeating obvious information.

Events:
${eventTexts}

Summary:`;

  try {
    const response = await openai.chat.completions.create({
      model,
      messages: [
        {
          role: 'system',
          content: 'You are a concise memory summarizer. Extract only the most important facts, decisions, and open questions.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      temperature: 0.1,
      max_tokens: maxTokens
    });
    
    const summary = response.choices[0]?.message?.content?.trim() || '';
    console.log(`[memory-summarizer] Summarized ${events.length} events → ${summary.length} chars`);
    
    return summary;
  } catch (error) {
    console.error('[memory-summarizer] Failed to summarize:', error.message);
    throw error;
  }
}

/**
 * Check if summarization is needed and execute if threshold reached
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} params.profileId - Profile ID
 * @param {object} params.cfg - Global config
 * @param {object} params.store - Memory store instance
 * @returns {Promise<object|null>} Summary result or null if not needed
 */
export async function summarizeIfNeeded({ actor, profileId, cfg, store }) {
  const memCfg = cfg.memory || {};
  const summarizeAfter = memCfg.summarize_after || 50; // Default: summarize after 50 events
  const keepAfterSummary = memCfg.keep_after_summary || 10; // Default: keep last 10 events
  const summarizerModel = memCfg.summarizer_model || 'gpt-4o-mini';
  
  // Count current events
  const count = await store.countEvents({ actor, profileId, cfg });
  
  console.log(`[memory-summarizer] Profile ${profileId} has ${count} events (threshold: ${summarizeAfter})`);
  
  if (count < summarizeAfter) {
    return null; // No summarization needed
  }
  
  console.log(`[memory-summarizer] Summarizing ${count} events for ${actor}/${profileId}`);
  
  // Get all recent events
  const events = await store.getRecents({ 
    actor, 
    profileId, 
    limit: summarizeAfter,
    cfg
  });
  
  // Generate summary
  const summaryText = await summarizeEvents(events, summarizerModel);
  
  // Get existing summary (if any) and append
  const existingSummary = await store.getSummary({ actor, profileId, cfg });
  const combinedSummary = existingSummary
    ? `${existingSummary}\n\n---\n\n${summaryText}`
    : summaryText;
  
  // Save updated summary
  await store.setSummary({ 
    actor, 
    profileId, 
    text: combinedSummary, 
    cfg
  });
  
  // Prune old events, keep only recent ones
  const pruneResult = await store.pruneKeepLast({ 
    actor, 
    profileId, 
    keep: keepAfterSummary,
    cfg
  });
  
  console.log(`[memory-summarizer] Summary saved, pruned ${pruneResult.deleted} old events`);
  
  return {
    eventsProcessed: count,
    summaryLength: summaryText.length,
    eventsPruned: pruneResult.deleted,
    eventsKept: pruneResult.kept
  };
}

export default {
  summarizeEvents,
  summarizeIfNeeded
};
