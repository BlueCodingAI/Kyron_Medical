import { desc, eq } from 'drizzle-orm';
import { getDb } from '../db/pool.js';
import { noteVersions, providerStyleProfiles } from '../db/schema.js';
import { logger } from '../lib/logger.js';
import { getOpenAI, models } from '../ai/openai.js';

/** The provider's learned writing-style summary, injected into generation prompts. */
export async function getStyleSummary(providerId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ summary: providerStyleProfiles.styleSummary })
    .from(providerStyleProfiles)
    .where(eq(providerStyleProfiles.providerId, providerId));
  return row?.summary ?? null;
}

/**
 * Pioneer feature: derive a compact writing-style profile from a provider's most
 * recent saved notes and upsert it. Injected into future generation prompts so
 * the AI matches each provider's voice. Runs out-of-band (fire-and-forget after
 * a save); failures are logged, never thrown.
 */
export async function rebuildStyleProfile(providerId: string): Promise<void> {
  try {
    const db = getDb();
    const notes = await db
      .select({
        subjective: noteVersions.subjective,
        objective: noteVersions.objective,
        assessment: noteVersions.assessment,
        plan: noteVersions.plan,
      })
      .from(noteVersions)
      .where(eq(noteVersions.savedBy, providerId))
      .orderBy(desc(noteVersions.createdAt))
      .limit(8);
    if (notes.length < 2) return; // not enough signal yet

    const samples = notes
      .map((n) => [n.subjective, n.objective, n.assessment, n.plan].join('\n'))
      .join('\n---\n')
      .slice(0, 8000);

    const res = await getOpenAI().chat.completions.create({
      model: models().fast,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            "Summarize this clinician's SOAP-note WRITING STYLE — tone, sentence length, formatting " +
            'habits, vocabulary, abbreviations, and structure — in 4-6 concise bullet points. Describe ' +
            'HOW they write, not the clinical content of any specific note. Output plain-text bullets only.',
        },
        { role: 'user', content: samples },
      ],
    });
    const summary = res.choices[0]?.message?.content?.trim();
    if (!summary) return;

    await db
      .insert(providerStyleProfiles)
      .values({
        providerId,
        styleSummary: summary,
        derivedFromVersionCount: notes.length,
        lastRebuiltAt: new Date(),
      })
      .onConflictDoUpdate({
        target: providerStyleProfiles.providerId,
        set: { styleSummary: summary, derivedFromVersionCount: notes.length, lastRebuiltAt: new Date() },
      });
    logger.info({ providerId, notes: notes.length }, 'rebuilt provider style profile');
  } catch (err) {
    logger.warn({ err, providerId }, 'style profile rebuild failed');
  }
}
