import OpenAI from 'openai';
import { getConfig } from '../config/index.js';
import { getProxyAgent } from './proxyAgent.js';

let client: OpenAI | null = null;

/**
 * Singleton OpenAI-compatible client. `baseURL` lets it target OpenAI, Azure
 * OpenAI, an OpenAI-compatible gateway, or a local Ollama server without any
 * other code change (defaults to OpenAI when unset).
 */
export function getOpenAI(): OpenAI {
  if (!client) {
    const cfg = getConfig().openai;
    const agent = getProxyAgent();
    client = new OpenAI({
      apiKey: cfg.apiKey,
      baseURL: cfg.baseUrl,
      maxRetries: 2,
      ...(agent ? { httpAgent: agent } : {}),
    });
  }
  return client;
}

/**
 * Model selection is config-driven (env/Secrets), never hard-coded, so models
 * can be swapped without code changes. Rationale defended in docs/WALKTHROUGH:
 *  - generation: the one reasoning task that streams to the user
 *  - fast:       cheap/low-latency tier for guardrails (validation, red flags)
 *  - rerank:     light judgment for ICD-10 reranking
 *  - embedding:  small embedding model; tiny corpus, recall is what matters
 */
export function models() {
  return getConfig().openai.models;
}
