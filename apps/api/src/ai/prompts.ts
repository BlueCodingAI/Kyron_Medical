export interface SystemPromptOptions {
  templateName?: string | null;
  templateBody?: string | null;
  styleSummary?: string | null;
  hasPriorNotes: boolean;
}

/**
 * Assemble the SOAP-generation system prompt fresh per request from:
 *  - the selected template body (fetched fresh from the DB -> admin edits apply)
 *  - the provider's learned writing-style profile (pioneer feature)
 *  - a patient-context availability HINT (not the data itself — the model must
 *    fetch history via the get_patient_history tool)
 *  - the ICD-10 grounding rule (codes only via the search_icd10 tool)
 *  - the delimited-section output contract (parsed + stripped server-side)
 */
export function buildSystemPrompt(opts: SystemPromptOptions): string {
  const sections: string[] = [];

  sections.push(
    'You are a clinical documentation assistant generating a SOAP note for a licensed provider. ' +
      'Write in precise, professional clinical language. Use ONLY information present in the ' +
      'transcript and any tool results. Never fabricate findings, vitals, or history. If a section ' +
      'has no supporting information, state that explicitly (e.g. "No objective findings documented").',
  );

  if (opts.templateBody) {
    sections.push(
      `ENCOUNTER TEMPLATE${opts.templateName ? ` — ${opts.templateName}` : ''}:\n${opts.templateBody}`,
    );
  }

  if (opts.styleSummary) {
    sections.push(
      `PROVIDER WRITING STYLE — match this provider's voice and formatting habits:\n${opts.styleSummary}`,
    );
  }

  sections.push(
    opts.hasPriorNotes
      ? 'PATIENT CONTEXT: This patient HAS prior encounters in the system. Before writing the ' +
          'Assessment, you MUST call the get_patient_history tool to retrieve them, and reference ' +
          'relevant prior diagnoses and treatments where clinically appropriate (e.g. "continued ' +
          'management of...", "since the last visit...").'
      : 'PATIENT CONTEXT: This is a first-time patient with no prior history in the system. Do not ' +
          'call get_patient_history.',
  );

  sections.push(
    'ICD-10 GROUNDING RULE: You MUST NOT invent ICD-10 codes from memory. To assign any diagnosis ' +
      'code, call the search_icd10 tool with the condition phrase and choose from the returned ' +
      'candidates. If no suitable code is returned, state the diagnosis without a code rather than ' +
      'guessing. The Assessment must include at least one ICD-10 code obtained via search_icd10.',
  );

  sections.push(
    'OUTPUT CONTRACT: Emit the note using EXACTLY these delimiters and nothing else outside them ' +
      '(no preamble, no markdown headings):\n' +
      '<<SECTION:SUBJECTIVE>>\n...\n<<SECTION:OBJECTIVE>>\n...\n<<SECTION:ASSESSMENT>>\n...\n' +
      '<<SECTION:PLAN>>\n...\n<<END>>\n' +
      'Write the diagnosis names in the Assessment prose; the specific ICD-10 codes are recorded ' +
      'separately via the tool, so you do not need to print the code numbers inline.',
  );

  return sections.join('\n\n');
}

export function buildUserMessage(transcript: string): string {
  return `Encounter transcript / clinical observations:\n\n${transcript.trim()}`;
}
