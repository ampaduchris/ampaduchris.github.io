import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BEGIN, END, computeFigures, figureRows, renderRows, replaceBlock, reviewHead, specRows, taggedIds, unsupportedNumbers, type Input } from '../../src/lib/essay1';
import { parseNote } from '../../src/lib/claims';
import { parseEvidence } from '../../src/lib/evidence';

const input: Input = JSON.parse(readFileSync('src/data/essay1.snapshot.json', 'utf8'));
const evidence = readFileSync('src/data/evidence.yml', 'utf8');
const ESSAY = 'src/content/notes/directing-a-coding-agent.mdx';
const observations = () => new Map(parseEvidence(evidence).map((r) => [r.id, r.observation]));

describe('essay 1 figures', () => {
  test('[REQ-030] the count rows in evidence.yml are exactly what the script computes from the snapshot', () => {
    const committed = evidence.slice(evidence.indexOf(BEGIN), evidence.indexOf(END) + END.length);
    expect(committed).toBe(renderRows(figureRows(input)));
  });

  test('[REQ-030] a changed input changes the row, so a typed number cannot survive', () => {
    const changed: Input = structuredClone(input);
    changed.repos[0].review_head = changed.repos[0].review_head.replace(/must-fix \d+/, 'must-fix 99');
    expect(renderRows(figureRows(changed))).not.toBe(renderRows(figureRows(input)));
  });

  test('[REQ-030] every number in the essay sits in a figure whose row holds it', () => {
    const { body } = parseNote(readFileSync(ESSAY, 'utf8'));
    expect(unsupportedNumbers(body, observations())).toEqual([]);
  });

  test('[REQ-030] a wrong figure, a bare digit and a number word are each reported', () => {
    const rows = new Map([['E1', 'It found 4 of 8.']]);
    expect(unsupportedNumbers('<Fig row="E1">4 of 8</Fig>.<Ref id="E1" />', rows)).toEqual([]);
    expect(unsupportedNumbers('<Fig row="E1">5 of 8</Fig>', rows)).toEqual(['figure 5 is not in row E1']);
    expect(unsupportedNumbers('It found 4 faults in seven files.', rows)).toEqual(['digit 4 outside a figure', 'number word "seven" outside a figure']);
  });

  test('[REQ-030] the essay is between 800 and 1,200 words', () => {
    const { body } = parseNote(readFileSync(ESSAY, 'utf8'));
    const words = body.replace(/<[^>]+>/g, ' ').replace(/^##.*$/gm, ' ').split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
    expect(words).toBeGreaterThanOrEqual(800);
    expect(words).toBeLessThanOrEqual(1200);
  });

  test('[REQ-030] the parsers read a specification row, a test tag and a review head', () => {
    expect(specRows('| REQ-901 | MUST | x |\n| REQ-902 | MUST NOT | y |\ntext')).toEqual(['REQ-901 MUST', 'REQ-902 MUST NOT']);
    expect(taggedIds(['@pytest.mark.req("REQ-901", "REQ-902")\n# REQ-903'], 'python')).toEqual(['REQ-901', 'REQ-902']);
    // Built from parts, so that scripts/trace.py does not read this fixture as a test title.
    const fixture = `${'test'}('[REQ-904, REQ-905] a', f); // REQ-906`;
    expect(taggedIds([fixture], 'typescript')).toEqual(['REQ-904', 'REQ-905']);
    expect(reviewHead('# R\n- Findings: 2\n## What was run\nmore')).toBe('# R\n- Findings: 2');
    expect(computeFigures(input).reviewsWithMustFixOnGreen).toBeLessThanOrEqual(input.repos.length);
  });

  test('[REQ-029] writing the rows twice gives the same file', () => {
    const block = renderRows(figureRows(input));
    expect(replaceBlock(replaceBlock(evidence, block), block)).toBe(evidence);
    const other = renderRows([{ id: 'E999', date: '2026-12-04', observation: 'another row', recorded: 'a fixture' }]);
    const swapped = replaceBlock(evidence, other);
    expect(swapped).toContain('id: E999');
    expect(swapped).not.toContain('id: E40\n');
    expect(replaceBlock(swapped, block)).toBe(evidence);
  });
});
