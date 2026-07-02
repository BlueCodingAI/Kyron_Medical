import type OpenAI from 'openai';
import type { Icd10SearchResult } from '@scribe/shared';
import { getPatientHistory } from '../services/patients.js';
import { retrieveIcd10 } from './icd10Retrieval.js';

export type ChatTool = OpenAI.Chat.Completions.ChatCompletionTool;

export const TOOLS: ChatTool[] = [
  {
    type: 'function',
    function: {
      name: 'get_patient_history',
      description:
        "Retrieve this patient's prior encounter history (saved SOAP notes and diagnoses). Call " +
        'this for returning patients before writing the Assessment, to reference prior diagnoses ' +
        'and treatments. The patient is resolved server-side; no arguments are required.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_icd10',
      description:
        'Search the ICD-10 code corpus for codes matching a clinical condition or symptom phrase. ' +
        'Use this to ground every ICD-10 code you assign — do not invent codes from memory.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'A condition or symptom phrase, e.g. "type 2 diabetes" or "low back pain".',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
];

export interface ToolContext {
  patientId: string;
  currentEncounterId: string;
}

export async function executePatientHistory(ctx: ToolContext): Promise<string> {
  const history = await getPatientHistory(ctx.patientId, {
    excludeEncounterId: ctx.currentEncounterId,
    limit: 5,
  });
  if (history.length === 0) {
    return JSON.stringify({ priorEncounters: [], note: 'No prior encounters on record.' });
  }
  return JSON.stringify({ priorEncounters: history });
}

export interface SearchIcd10Outcome {
  content: string;
  results: Icd10SearchResult[];
}

export async function executeSearchIcd10(args: unknown): Promise<SearchIcd10Outcome> {
  const query =
    typeof args === 'object' && args && 'query' in args ? String((args as { query: unknown }).query) : '';
  if (!query.trim()) {
    return { content: JSON.stringify({ candidates: [] }), results: [] };
  }
  const results = await retrieveIcd10(query, { topK: 6 });
  return {
    content: JSON.stringify({
      candidates: results.map((r) => ({ code: r.code, description: r.description })),
    }),
    results,
  };
}
