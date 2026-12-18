// The numbers of essay 1, computed from the release tags of the four repositories it is about.
// Pure functions only. scripts/essay1.ts fetches the inputs and writes them to src/data/essay1.snapshot.json.
import { parseBuildLog } from './numbers';

export const TAG = 'v1.0.0';
export const OWNER = 'ampaduchris';
export const REPOS = [
  { repo: 'inkproof', review: 'docs/reviews/1.7.md', lang: 'python' },
  { repo: 'ampaduchris.github.io', review: 'docs/reviews/5.6.md', lang: 'typescript' },
  { repo: 'direct-and-approve', review: 'docs/reviews/9.4.md', lang: 'python' },
  { repo: 'prompts-on-trial', review: 'docs/reviews/7.4.md', lang: 'python' },
] as const;

export interface RepoInput {
  repo: string;
  sha: string;
  tag_date: string; // committer date of the tagged commit, ISO 8601
  spec_rows: string[]; // "REQ-001 MUST"
  tagged: string[]; // requirement ids named by a test
  build_log: string;
  review_head: string; // the lines of the review above its first section
  review_checks: string[]; // "name: conclusion" for the reviewed commit
  mutation: string[]; // the lines that hold the mutation result
  prs: { number: number; author: string; merged_at: string | null }[];
  hand_edit_rows: number; // table rows of DEVIATIONS.md that mention a hand edit
  samples?: { good: number; bad: number };
  fixtures?: { planted: number; control: number };
}
export interface Input { generated_at: string; repos: RepoInput[] }

const ROW = /^\|\s*(REQ-\d{3})\s*\|\s*(MUST NOT|MUST|SHOULD|MAY)\s*\|/;

export function specRows(text: string): string[] {
  return text.split('\n').flatMap((l) => { const m = ROW.exec(l); return m ? [`${m[1]} ${m[2]}`] : []; });
}

/** Ids named by a test: `mark.req("REQ-001", ...)` in Python, `[REQ-001, ...]` in a test title in TypeScript. */
export function taggedIds(files: string[], lang: string): string[] {
  const ids = new Set<string>();
  const outer = lang === 'python' ? /mark\.req\(([^)]*)\)/g : /(?:test|it)\(\s*(['"`])((?:(?!\1).)*)\1/g;
  for (const text of files) {
    for (const m of text.matchAll(outer)) {
      const part = lang === 'python' ? m[1] : m[2];
      for (const id of part.matchAll(/REQ-\d{3}/g)) ids.add(id[0]);
    }
  }
  return [...ids].sort();
}

export function reviewHead(text: string): string {
  const end = text.indexOf('\n## ');
  return text.slice(0, end === -1 ? text.length : end);
}

const MUTATION_LINES = [/Total mutants:/, /Killed \(including timeouts\):/, /Before the [\d.]+ tests the run gave/, /^\| \*\*All\*\*/,
  /\d+ mutants, \d+ killed/, /No mutmut score exists/, /^\| [1-9] \|.*(mutmut|test|copied|files)/i, /killed on all \d+ runs/, /^\| REQ-092 /];

export function mutationLines(texts: string[]): string[] {
  return texts.flatMap((t) => t.split('\n')).filter((l) => MUTATION_LINES.some((re) => re.test(l))).map((l) => l.slice(0, 400));
}

function find(lines: string | string[], re: RegExp, what: string): number[] {
  const m = re.exec(Array.isArray(lines) ? lines.join('\n') : lines);
  if (!m) throw new Error(`essay1: cannot find ${what}`);
  return m.slice(1).map(Number);
}

export interface RepoFigures {
  requirements: number; musts: number; mustsTested: number;
  sessions: number; notVerified: number; minutes: number; effortFromRecord: number;
  findings: number; mustFix: number; reviewChecks: number; reviewChecksPassed: number;
  prsMerged: number; handEdits: number;
}

export function repoFigures(r: RepoInput): RepoFigures {
  const rows = r.spec_rows.map((s) => { const [id, ...level] = s.split(' '); return { id, level: level.join(' ') }; });
  const musts = rows.filter((x) => x.level.startsWith('MUST'));
  const tagged = new Set(r.tagged);
  const log = parseBuildLog(r.repo, r.build_log);
  const [findings] = find(r.review_head, /Findings: (\d+)/, `${r.repo} findings`);
  const [mustFix] = find(r.review_head, /must-fix (\d+)/, `${r.repo} must-fix`);
  return {
    requirements: rows.length,
    musts: musts.length,
    mustsTested: musts.filter((x) => tagged.has(x.id)).length,
    sessions: log.length,
    notVerified: log.reduce((n, x) => n + x.not_verified, 0),
    minutes: log.reduce((n, x) => n + (x.minutes ?? 0), 0),
    effortFromRecord: r.build_log.split('\n').filter((l) => /^\|\s*20\d\d-/.test(l) && /session record/i.test(l.split('|')[4] ?? '')).length,
    findings, mustFix,
    reviewChecks: r.review_checks.length,
    reviewChecksPassed: r.review_checks.filter((c) => c.endsWith(': success')).length,
    prsMerged: r.prs.filter((p) => p.author === OWNER && p.merged_at !== null && p.merged_at <= r.tag_date).length,
    handEdits: r.hand_edit_rows,
  };
}

export interface Figures {
  repos: Record<string, RepoFigures>;
  total: RepoFigures;
  reviewsWithMustFixOnGreen: number;
  calibration: { found: number; planted: number };
  mutation: {
    floor: number;
    inkproof: { before: number; after: number; total: number };
    site: { killed: number; total: number };
    prompts: { killed: number; total: number };
    directAttempts: number;
    directProbeRuns: number;
  };
  samples: { good: number; bad: number };
  fixtures: { planted: number; control: number };
}

export function computeFigures(input: Input): Figures {
  const by = (name: string) => {
    const r = input.repos.find((x) => x.repo === name);
    if (!r) throw new Error(`essay1: no input for ${name}`);
    return r;
  };
  const repos = Object.fromEntries(input.repos.map((r) => [r.repo, repoFigures(r)]));
  const total = Object.values(repos).reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k as keyof RepoFigures] + b[k as keyof RepoFigures]])) as unknown as RepoFigures);
  const ink = by('inkproof').mutation;
  const [inkTotal] = find(ink, /Total mutants: (\d+)/, 'inkproof total mutants');
  const [inkAfter] = find(ink, /Killed \(including timeouts\): (\d+)/, 'inkproof killed');
  const [killed, timeouts] = find(ink, /run gave (\d+) killed, (\d+) timeouts/, 'inkproof first run');
  const [floor] = find(ink, /REQ-092 .*?(\d+)%/, 'inkproof floor');
  const [sKilled, sSurvived, sNone] = find(by('ampaduchris.github.io').mutation, /\*\*All\*\* \| \*\*[\d.]+\*\* \| \*\*[\d.]+\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\*/, 'site mutation');
  const [pTotal, pKilled] = find(by('prompts-on-trial').mutation, /(\d+) mutants, (\d+) killed/, 'prompts-on-trial mutation');
  const direct = by('direct-and-approve').mutation;
  if (!direct.some((l) => l.includes('No mutmut score exists'))) throw new Error('essay1: direct-and-approve now holds a score');
  const [directProbeRuns] = find(direct, /killed on all (\d+) runs/, 'direct-and-approve probe runs');
  const [found, planted] = find(by('inkproof').review_head, /Calibration: (\d+) of (\d+) planted/, 'calibration');
  const samples = by('prompts-on-trial').samples;
  const fixtures = by('inkproof').fixtures;
  if (!samples || !fixtures) throw new Error('essay1: planted cases are missing');
  return {
    repos, total,
    reviewsWithMustFixOnGreen: Object.values(repos).filter((r) => r.mustFix > 0 && r.reviewChecks > 0 && r.reviewChecks === r.reviewChecksPassed).length,
    calibration: { found, planted },
    mutation: {
      floor,
      inkproof: { before: killed + timeouts, after: inkAfter, total: inkTotal },
      site: { killed: sKilled, total: sKilled + sSurvived + sNone },
      prompts: { killed: pKilled, total: pTotal },
      directAttempts: direct.filter((l) => /^\| [1-9] \|/.test(l)).length,
      directProbeRuns,
    },
    samples, fixtures,
  };
}

export interface Row { id: string; date: string; observation: string; recorded: string }

const day = (iso: string) => iso.slice(0, 10);

/** The evidence rows that hold counts. Their text is written here and nowhere else, so a number cannot be typed by hand. */
export function figureRows(input: Input): Row[] {
  const f = computeFigures(input);
  const latest = day(input.repos.map((r) => r.tag_date).sort().at(-1)!);
  const [ink, site, direct, prompts] = ['inkproof', 'ampaduchris.github.io', 'direct-and-approve', 'prompts-on-trial'].map((n) => f.repos[n]);
  const t = f.total;
  const m = f.mutation;
  const n = input.repos.length;
  const per = (k: (r: RepoFigures) => string) => `inkproof ${k(ink)}, this site ${k(site)}, direct-and-approve ${k(direct)}, prompts-on-trial ${k(prompts)}`;
  const from = (what: string) => `Counted by the essay figures script from ${what} at the first release tag of each repository.`;
  return [
    { id: 'E40', date: latest, observation: `The ${n} specifications hold ${t.requirements} requirements, ${t.musts} of them mandatory (MUST). A test names ${t.mustsTested} of the ${t.musts} mandatory ones: ${per((r) => `${r.mustsTested} of ${r.musts}`)}.`, recorded: from('the specification and the tests') },
    { id: 'E41', date: latest, observation: `The ${n} code reviews, one per repository, made ${t.findings} findings, ${t.mustFix} of them must-fix: ${per((r) => `${r.mustFix} of ${r.findings}`)}. In ${f.reviewsWithMustFixOnGreen} of ${n} reviews there were must-fix findings on a commit whose automatic checks had all passed (${t.reviewChecksPassed} of ${t.reviewChecks} checks).`, recorded: from('the review files and the check records of the reviewed commits') },
    { id: 'E42', date: latest, observation: `The inkproof mutation test, run on its matching and verification files, killed ${m.inkproof.before} of ${m.inkproof.total} mutants when first run, after the review, against a floor of ${m.floor} in 100. With tests added it killed ${m.inkproof.after} of ${m.inkproof.total}.`, recorded: from('the mutation report') },
    { id: 'E43', date: latest, observation: `Mutation tests killed ${m.site.killed} of ${m.site.total} mutants in this site and ${m.prompts.killed} of ${m.prompts.total} in prompts-on-trial. In direct-and-approve the tool stopped on each of ${m.directAttempts} attempts, so that repository has no score.`, recorded: from('the mutation reports') },
    { id: 'E44', date: latest, observation: `prompts-on-trial ships ${f.samples.bad} sample answers with a planted fault and ${f.samples.good} good ones. inkproof has ${f.fixtures.planted} planted leak files and ${f.fixtures.control} correctly redacted control. Before the first review, the reviewer was set ${f.calibration.planted} planted defects and found ${f.calibration.found}.`, recorded: from('the sample manifest, the specification and the first review') },
    { id: 'E45', date: latest, observation: `The build logs hold ${t.sessions} sessions and ${t.minutes} recorded minutes, and report ${t.notVerified} checks as not verified: ${per((r) => `${r.notVerified} in ${r.sessions} sessions`)}.`, recorded: from('the build logs') },
    { id: 'E46', date: latest, observation: `${t.prsMerged} pull requests opened under my account, which the agent uses, were merged before the releases. ${t.handEdits} rows of the deviation logs record an edit to code by my hand.`, recorded: from('the pull request records and the deviation logs') },
    { id: 'E47', date: latest, observation: `In ${t.effortFromRecord} of ${t.sessions} build log rows the effort setting is taken from the application's session record, not from the agent's own account.`, recorded: from('the build logs') },
  ];
}

export const BEGIN = '# BEGIN essay 1 figures: written by scripts/essay1.ts, do not edit by hand';
export const END = '# END essay 1 figures';

const quote = (s: string) => JSON.stringify(s);

export function renderRows(rows: Row[]): string {
  return [BEGIN, ...rows.map((r) => `- id: ${r.id}\n  date: ${r.date}\n  observation: ${quote(r.observation)}\n  recorded: ${quote(r.recorded)}`), END].join('\n');
}

export function replaceBlock(yaml: string, block: string): string {
  const a = yaml.indexOf(BEGIN);
  const b = yaml.indexOf(END);
  if (a === -1 || b === -1) return `${yaml.replace(/\n*$/, '\n')}${block}\n`;
  return yaml.slice(0, a) + block + yaml.slice(b + END.length);
}

/** Every digit and number word in an essay body must sit in a figure whose row holds that number. */
export function unsupportedNumbers(body: string, observations: Map<string, string>): string[] {
  const errors: string[] = [];
  const rest = body.replace(/<Fig\s+row="([^"]+)"\s*>([\s\S]*?)<\/Fig>/g, (_m, row, inner) => {
    const held = new Set((observations.get(row) ?? '').match(/\d+/g) ?? []);
    for (const num of String(inner).match(/\d+/g) ?? []) if (!held.has(num)) errors.push(`figure ${num} is not in row ${row}`);
    return ' ';
  }).replace(/<Ref\s+id="[^"]+"\s*\/>/g, ' ');
  for (const m of rest.match(/\d+/g) ?? []) errors.push(`digit ${m} outside a figure`);
  for (const m of rest.match(/\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|dozens?)\b/gi) ?? []) errors.push(`number word "${m}" outside a figure`);
  return errors;
}
