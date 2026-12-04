// Computes the numbers of essay 1 and writes them as evidence rows.
//
//   npm run essay1               fetch the release tags and GitHub's records, write the snapshot and the rows
//   npm run essay1 -- --check    fetch and fail if the committed rows differ (the reader's check)
//   npm run essay1 -- --from-snapshot   rewrite the rows from the committed snapshot, with no network
//
// The unit tests recompute the rows from the committed snapshot, with no network. Needs git, and the gh CLI logged in.
// The repositories are cloned into a temporary folder and only read: nothing in them is run.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { OWNER, REPOS, TAG, figureRows, mutationLines, renderRows, replaceBlock, reviewHead, specRows, taggedIds, BEGIN, END, type Input, type RepoInput } from '../src/lib/essay1';
import { serialise } from '../src/lib/numbers';

const SNAPSHOT = 'src/data/essay1.snapshot.json';
const EVIDENCE = 'src/data/evidence.yml';
const check = process.argv.includes('--check');
const offline = process.argv.includes('--from-snapshot');

const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const api = (path: string) => (JSON.parse(run('gh', ['api', '--paginate', '--slurp', path])) as any[]).flat();

function walk(dir: string, keep: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(dir, e.name), keep) : keep(e.name) ? [join(dir, e.name)] : []);
}

function fetchRepo(root: string, { repo, review, lang }: (typeof REPOS)[number]): RepoInput {
  const dir = join(root, repo);
  run('git', ['clone', '--quiet', '--depth', '1', '--branch', TAG, `https://github.com/${OWNER}/${repo}.git`, dir]);
  const read = (p: string) => { try { return readFileSync(join(dir, p), 'utf8'); } catch { return ''; } };
  const tests = walk(join(dir, 'tests'), (f) => f.endsWith(lang === 'python' ? '.py' : '.ts')).map((f) => readFileSync(f, 'utf8'));
  const head = reviewHead(read(review));
  const reviewed = /Commit reviewed: `?([0-9a-f]{40})/.exec(head)?.[1];
  if (!reviewed) throw new Error(`${repo}: the review names no commit`);
  const checks = api(`repos/${OWNER}/${repo}/commits/${reviewed}/check-runs?per_page=100`).flatMap((p: any) => p.check_runs ?? [p]);
  const spec = read('docs/spec.md');
  const out: RepoInput = {
    repo,
    sha: run('git', ['-C', dir, 'rev-parse', 'HEAD']).trim(),
    tag_date: new Date(run('git', ['-C', dir, 'log', '-1', '--format=%cI']).trim()).toISOString().replace('.000Z', 'Z'),
    spec_rows: specRows(spec),
    tagged: taggedIds(tests, lang),
    build_log: read('docs/BUILD-LOG.md'),
    review_head: head,
    review_checks: checks.map((c: any) => `${c.name}: ${c.conclusion}`).sort(),
    mutation: mutationLines([read('docs/MUTATION.md'), read('docs/mutation.md') === read('docs/MUTATION.md') ? '' : read('docs/mutation.md'), spec]),
    prs: api(`repos/${OWNER}/${repo}/pulls?state=all&per_page=100`).map((p: any) => ({ number: p.number, author: p.user.login, merged_at: p.merged_at ?? null })).sort((a, b) => a.number - b.number),
    hand_edit_rows: read('docs/DEVIATIONS.md').split('\n').filter((l) => /^\|\s*DEV-/.test(l) && /hand[- ]edit/i.test(l)).length,
  };
  if (repo === 'prompts-on-trial') {
    const samples = parse(read('evals/samples/manifest.yaml')).samples as { must_fail: string[] }[];
    out.samples = { good: samples.filter((s) => s.must_fail.length === 0).length, bad: samples.filter((s) => s.must_fail.length > 0).length };
  }
  if (repo === 'inkproof') {
    out.fixtures = { planted: (spec.match(/^\| A\d\d \| (?!REQ)/gm) ?? []).length, control: (spec.match(/^\| C\d\d \| (?!REQ)/gm) ?? []).length };
  }
  // A review and its pull requests outside the release do not count: later records would change the snapshot.
  out.prs = out.prs.filter((p) => p.merged_at !== null && p.merged_at <= out.tag_date);
  return out;
}

function fetchInput(): Input {
  const root = mkdtempSync(join(tmpdir(), 'essay1-'));
  try {
    return { generated_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), repos: REPOS.map((r) => fetchRepo(root, r)) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const input: Input = offline ? JSON.parse(readFileSync(SNAPSHOT, 'utf8')) : fetchInput();

const evidence = readFileSync(EVIDENCE, 'utf8');
const block = renderRows(figureRows(input));
if (check) {
  const committed = evidence.slice(evidence.indexOf(BEGIN), evidence.indexOf(END) + END.length);
  console.log(committed === block ? 'essay 1 figures match the release tags' : 'essay 1 figures differ from the release tags');
  process.exit(committed === block ? 0 : 1);
}
if (!offline) writeFileSync(SNAPSHOT, serialise(input));
writeFileSync(EVIDENCE, replaceBlock(evidence, block));
console.log(`wrote ${SNAPSHOT} and the figure rows of ${EVIDENCE}`);
