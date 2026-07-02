import type { SoapSection } from '@scribe/shared';

// Single source of truth for the section delimiters. The generation prompt
// instructs the model to emit exactly these; the parser strips them so they are
// invisible to the user while yielding clean structured output to save.
export const SECTION_MARKERS: { token: string; section: SoapSection | null }[] = [
  { token: '<<SECTION:SUBJECTIVE>>', section: 'subjective' },
  { token: '<<SECTION:OBJECTIVE>>', section: 'objective' },
  { token: '<<SECTION:ASSESSMENT>>', section: 'assessment' },
  { token: '<<SECTION:PLAN>>', section: 'plan' },
  { token: '<<END>>', section: null },
];

export interface SectionStreamHandlers {
  onSection(section: SoapSection): void;
  onToken(section: SoapSection, text: string): void;
}

function matchMarkerAtStart(buffer: string): { len: number; section: SoapSection | null } | null {
  for (const m of SECTION_MARKERS) {
    if (buffer.startsWith(m.token)) return { len: m.token.length, section: m.section };
  }
  return null;
}

function couldBeMarkerPrefix(buffer: string): boolean {
  return SECTION_MARKERS.some((m) => m.token.startsWith(buffer) && buffer.length < m.token.length);
}

/**
 * Streaming state machine that consumes raw model token deltas, emits section
 * transitions + text tokens, and accumulates each section's prose. Markers may
 * be split across deltas, so a possible-partial-marker tail is held back until
 * the next delta resolves it.
 */
export class SectionStreamParser {
  private buffer = '';
  private current: SoapSection | null = null;
  private readonly sections: Record<SoapSection, string> = {
    subjective: '',
    objective: '',
    assessment: '',
    plan: '',
  };

  constructor(private readonly handlers: SectionStreamHandlers) {}

  push(delta: string): void {
    this.buffer += delta;
    for (;;) {
      const idx = this.buffer.indexOf('<<');
      if (idx === -1) {
        // No complete "<<" yet. Hold a trailing lone "<" — it may be the first
        // half of a marker arriving across delta boundaries.
        if (this.buffer.endsWith('<')) {
          this.emit(this.buffer.slice(0, -1));
          this.buffer = '<';
        } else {
          this.emit(this.buffer);
          this.buffer = '';
        }
        return;
      }
      if (idx > 0) {
        this.emit(this.buffer.slice(0, idx));
        this.buffer = this.buffer.slice(idx);
      }
      // buffer now starts with "<<"
      const match = matchMarkerAtStart(this.buffer);
      if (match) {
        this.buffer = this.buffer.slice(match.len);
        if (match.section) {
          this.current = match.section;
          this.handlers.onSection(match.section);
        } else {
          this.current = null; // <<END>>
        }
        continue;
      }
      if (couldBeMarkerPrefix(this.buffer)) {
        return; // wait for more data to complete (or refute) the marker
      }
      // Not a marker and not a prefix -> the "<<" is literal text.
      this.emit(this.buffer.slice(0, 2));
      this.buffer = this.buffer.slice(2);
    }
  }

  /** Flush any remaining buffered text at end of stream. */
  end(): void {
    if (this.buffer.length > 0 && !couldBeMarkerPrefix(this.buffer)) {
      this.emit(this.buffer);
    }
    this.buffer = '';
  }

  private emit(text: string): void {
    if (!text || this.current === null) return; // drop preamble/epilogue
    this.sections[this.current] += text;
    this.handlers.onToken(this.current, text);
  }

  getSections(): Record<SoapSection, string> {
    return { ...this.sections };
  }
}
