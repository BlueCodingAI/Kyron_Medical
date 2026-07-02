import { getConfig } from '../config/index.js';
import { getOpenAI } from './openai.js';

/** Embed a single query string for vector similarity search. */
export async function embedText(text: string): Promise<number[]> {
  const { models, embeddingDimensions, sendEmbeddingDimensions } = getConfig().openai;
  const res = await getOpenAI().embeddings.create({
    model: models.embedding,
    input: text,
    // Some OpenAI-compatible providers (e.g. Ollama) reject `dimensions`.
    ...(sendEmbeddingDimensions ? { dimensions: embeddingDimensions } : {}),
  });
  return res.data[0]!.embedding;
}

/** Format a JS number[] as a pgvector literal for parameterized SQL. */
export function toVectorLiteral(values: number[]): string {
  return `[${values.join(',')}]`;
}
