import type OpenAI from 'openai';
import type { Icd10Suggestion, SoapNote, SoapSection } from '@scribe/shared';
import { logger } from '../lib/logger.js';
import { getOpenAI } from './openai.js';
import { retrieveIcd10 } from './icd10Retrieval.js';
import { SectionStreamParser } from './streamParser.js';
import {
  TOOLS,
  type ToolContext,
  executePatientHistory,
  executeSearchIcd10,
} from './tools.js';

type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

const MAX_ROUNDS = 5;

export interface GenerationEmitter {
  status(phase: 'history' | 'icd10' | 'generating', message: string): void;
  section(name: SoapSection): void;
  token(name: SoapSection, text: string): void;
  icd10(suggestion: Icd10Suggestion): void;
}

export interface GenerationParams {
  systemPrompt: string;
  userMessage: string;
  model: string;
  toolContext: ToolContext;
  signal: AbortSignal;
}

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

/**
 * Run the agentic generation loop: stream from OpenAI with tools available, run
 * any tool calls (patient history + grounded ICD-10 search) against the pooled
 * DB, and continue until the model streams the final note. Section prose streams
 * through the parser (-> section/token events); ICD-10 codes are collected from
 * the grounding tool's results (never parsed from prose), guaranteeing every
 * saved code is real.
 */
export async function runGeneration(
  params: GenerationParams,
  emitter: GenerationEmitter,
): Promise<{ note: SoapNote }> {
  const openai = getOpenAI();
  const messages: ChatMessage[] = [
    { role: 'system', content: params.systemPrompt },
    { role: 'user', content: params.userMessage },
  ];
  const collected: Icd10Suggestion[] = [];
  let announcedGenerating = false;

  const parser = new SectionStreamParser({
    onSection: (s) => emitter.section(s),
    onToken: (s, text) => emitter.token(s, text),
  });

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const forceFinal = round === MAX_ROUNDS - 1;
    const stream = await openai.chat.completions.create(
      {
        model: params.model,
        temperature: 0.3,
        stream: true,
        tools: TOOLS,
        tool_choice: forceFinal ? 'none' : 'auto',
        messages,
      },
      { signal: params.signal },
    );

    const toolCalls = new Map<number, { id: string; name: string; args: string }>();
    let assistantContent = '';
    let finishReason: string | null = null;

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;
      const delta = choice.delta;

      if (delta?.content) {
        if (!announcedGenerating) {
          announcedGenerating = true;
          emitter.status('generating', 'Composing the SOAP note…');
        }
        assistantContent += delta.content;
        parser.push(delta.content);
      }
      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const cur = toolCalls.get(tc.index) ?? { id: '', name: '', args: '' };
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.name = tc.function.name;
          if (tc.function?.arguments) cur.args += tc.function.arguments;
          toolCalls.set(tc.index, cur);
        }
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }

    if (finishReason === 'tool_calls' && toolCalls.size > 0) {
      const calls = [...toolCalls.values()];
      messages.push({
        role: 'assistant',
        content: assistantContent || null,
        tool_calls: calls.map((t) => ({
          id: t.id,
          type: 'function',
          function: { name: t.name, arguments: t.args || '{}' },
        })),
      });

      for (const t of calls) {
        let resultContent = '';
        if (t.name === 'get_patient_history') {
          emitter.status('history', 'Retrieving patient history…');
          resultContent = await executePatientHistory(params.toolContext);
        } else if (t.name === 'search_icd10') {
          emitter.status('icd10', 'Matching ICD-10 codes…');
          const out = await executeSearchIcd10(parseArgs(t.args));
          resultContent = out.content;
          const top = out.results[0];
          if (top && !collected.some((c) => c.code === top.code)) {
            const suggestion: Icd10Suggestion = {
              code: top.code,
              description: top.description,
              confidence: top.score,
            };
            collected.push(suggestion);
            emitter.icd10(suggestion);
          }
        } else {
          resultContent = JSON.stringify({ error: `unknown tool ${t.name}` });
        }
        messages.push({ role: 'tool', tool_call_id: t.id, content: resultContent });
      }
      continue; // re-enter with tool results
    }

    break; // finish_reason === 'stop'
  }

  parser.end();
  const sections = parser.getSections();

  // Safety net: guarantee >=1 grounded code even if the model skipped the tool.
  if (collected.length === 0 && sections.assessment.trim()) {
    try {
      const fallback = await retrieveIcd10(sections.assessment.slice(0, 400), { topK: 1 });
      if (fallback[0]) {
        const s: Icd10Suggestion = {
          code: fallback[0].code,
          description: fallback[0].description,
          confidence: fallback[0].score,
        };
        collected.push(s);
        emitter.icd10(s);
      }
    } catch (err) {
      logger.warn({ err }, 'icd10 fallback failed');
    }
  }

  return {
    note: {
      subjective: sections.subjective,
      objective: sections.objective,
      assessment: sections.assessment,
      plan: sections.plan,
      icd10Codes: collected,
    },
  };
}
