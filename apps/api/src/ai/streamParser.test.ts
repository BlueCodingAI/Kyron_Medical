import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SoapSection } from '@scribe/shared';
import { SectionStreamParser } from './streamParser.js';

function collect() {
  const sectionsSeen: SoapSection[] = [];
  const tokens: { section: SoapSection; text: string }[] = [];
  const parser = new SectionStreamParser({
    onSection: (s) => sectionsSeen.push(s),
    onToken: (section, text) => tokens.push({ section, text }),
  });
  return { parser, sectionsSeen, tokens };
}

const FULL =
  '<<SECTION:SUBJECTIVE>>Patient reports cough.<<SECTION:OBJECTIVE>>Temp 38.1C.' +
  '<<SECTION:ASSESSMENT>>Acute bronchitis.<<SECTION:PLAN>>Rest and fluids.<<END>>';

test('parses a full note delivered in one chunk', () => {
  const { parser, sectionsSeen } = collect();
  parser.push(FULL);
  parser.end();
  assert.deepEqual(sectionsSeen, ['subjective', 'objective', 'assessment', 'plan']);
  const s = parser.getSections();
  assert.equal(s.subjective, 'Patient reports cough.');
  assert.equal(s.objective, 'Temp 38.1C.');
  assert.equal(s.assessment, 'Acute bronchitis.');
  assert.equal(s.plan, 'Rest and fluids.');
});

test('handles markers split across many small chunks', () => {
  const { parser } = collect();
  for (const ch of FULL) parser.push(ch); // one character at a time
  parser.end();
  const s = parser.getSections();
  assert.equal(s.subjective, 'Patient reports cough.');
  assert.equal(s.objective, 'Temp 38.1C.');
  assert.equal(s.assessment, 'Acute bronchitis.');
  assert.equal(s.plan, 'Rest and fluids.');
});

test('drops preamble before the first section marker', () => {
  const { parser, tokens } = collect();
  parser.push('Here is the note:\n<<SECTION:SUBJECTIVE>>Cough.<<END>>');
  parser.end();
  assert.equal(parser.getSections().subjective, 'Cough.');
  assert.ok(!tokens.some((t) => t.text.includes('Here is the note')));
});

test('treats a stray << in prose as literal text', () => {
  const { parser } = collect();
  parser.push('<<SECTION:ASSESSMENT>>BP << 120/80 is good.<<END>>');
  parser.end();
  assert.equal(parser.getSections().assessment, 'BP << 120/80 is good.');
});

test('splits a marker exactly at the << boundary', () => {
  const { parser } = collect();
  parser.push('<<SECTION:SUBJECTIVE>>A');
  parser.push('<<');
  parser.push('SECTION:PLAN>>B');
  parser.end();
  assert.equal(parser.getSections().subjective, 'A');
  assert.equal(parser.getSections().plan, 'B');
});
