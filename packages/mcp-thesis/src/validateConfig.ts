import { createIssueList, finalizeIssues, MAX_ISSUES_PER_RULE } from '@apexcharts-mcp/core';

export type Severity = 'error' | 'warning';

export interface ValidationIssue {
  severity: Severity;
  rule: string;
  path: string;
  message: string;
  fix?: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  issues: ValidationIssue[];
}

type AnyObj = Record<string, unknown>;

/*
 * Validates the properties a host sets on `<apex-thesis>`, as one object keyed
 * by property name. Shape only, and never the rows: a config holding `data` (or
 * rows under another name) is refused without reading it. This tool runs on a
 * hosted server, and ApexThesis promises that a person's rows go nowhere
 * (ApexThesis plan D5 rule 1: no hosted analysis); checking a config's shape
 * needs none of them.
 *
 * A run passes three layers, and an 'error' here is something one of them
 * refuses. Every rule is a claim about apex-thesis 0.1.0 and the
 * apexthesis-engine 0.6.2 it pins, checked against their source at those tags
 * and differentially against the published packages (289 configs through the
 * engine and the component's run path, and the element itself in a DOM):
 *   1. the engine: core/validate.ts (validateQuestion, checkFilter,
 *      validateEngineOptions), core/question.ts (resolveQuestion: metric is a
 *      declared measure, window at least 3, materiality in [0, 1)),
 *      core/context.ts (assertFilter's column check, the options ranges) and
 *      data/dataset.ts (normalizeRoles, validateRoles, validateOptions);
 *   2. the component's readInputs (project.ts), which re-reads the inputs after
 *      every run and refuses the run when a saved project could not hold them:
 *      names of at most 1,000 characters, a decision without control
 *      characters, a window from 3 to 10,000 as written, a whole-millisecond
 *      date, a safe-integer seed, a one-character CSV delimiter;
 *   3. the element's setters (apex-thesis.ts): undefined, null and '' read as
 *      unset, enumerated properties read anything else as their default,
 *      `manual` is `!!value`, `question` wins over `questions`, a preset is
 *      reported by `id ?? label`.
 * Messages follow the engine's and the component's wording, and quote any
 * received text through the engine's 40-character cut. What only the rows can
 * settle (a column present, a filter value present, a measure with numbers) is
 * left to the component, which says so itself.
 */

/** The element's settable properties (custom-elements.json, apex-thesis 0.1.0). */
export const SETTABLE = [
  'data',
  'roles',
  'datasetOptions',
  'question',
  'questions',
  'options',
  'mode',
  'theme',
  'locale',
  'localeText',
  'manual',
  'worker',
  'charts',
  'board',
  'view',
] as const;

/** Getter-only properties: they report state and are never set. */
export const READ_ONLY = ['analysis', 'activeQuestion', 'tested', 'engineThread', 'licenseExpiresAt', 'pinned'] as const;

/** Enumerated properties and their values; the first is the default anything else reads as. */
export const ENUMERATED: Record<string, readonly string[]> = {
  mode: ['answers', 'analyst'],
  theme: ['auto', 'light', 'dark'],
  worker: ['auto', 'off'],
  charts: ['auto', 'off'],
  board: ['auto', 'off'],
  view: ['workflow', 'board'],
};

/**
 * Properties every HTML element has. They work on `<apex-thesis>` as on any
 * element (the print report even reads `lang` and `dir`), so they are not
 * reported as unknown.
 */
const ELEMENT_PROPS = new Set([
  'id', 'className', 'class', 'classList', 'style', 'title', 'lang', 'dir', 'hidden', 'inert', 'slot',
  'tabIndex', 'accessKey', 'autofocus', 'draggable', 'translate', 'nonce', 'role', 'part',
]);

/** Keys that usually hold rows under another name: refused like `data` when they hold a list or text. */
const ROWS_LIKE = new Set(['data', 'rows', 'records', 'dataset', 'datarows', 'csv', 'table', 'items']);

const KNOWN = {
  roles: ['time', 'measures', 'dimensions', 'entity', 'drivers'],
  question: ['decision', 'metric', 'grain', 'window', 'materiality', 'expected', 'filter'],
  preset: ['id', 'label', 'question'],
  filter: ['column', 'value'],
  options: ['now', 'seed', 'resamples', 'alpha', 'scanAssociations'],
  datasetOptions: ['name', 'types', 'dateOrder', 'csv'],
  csv: ['delimiter'],
} as const;

const GRAINS = ['day', 'week', 'month'] as const;
const COLUMN_TYPES = ['number', 'date', 'string', 'boolean'] as const;
const MAX_DECISION_LENGTH = 2000;
const MAX_NAME_LENGTH = 1000;
const MAX_WINDOW = 10_000;
const MIN_WINDOW = 3;
const MAX_DATE = 8.64e15;
/** C0 control characters other than tab, line feed and carriage return (component project.ts). */
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;
/** Names a message lists before "and N more", as the engine's notAColumn does. */
const LISTED_NAMES = 20;

const isObject = (v: unknown): v is AnyObj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A field left out, as the engine and readInputs read nested fields. */
const absent = (v: unknown): v is null | undefined => v === undefined || v === null;
/** An element property left unset: its setter reads undefined, null and '' as the default. */
const unset = (v: unknown): boolean => v === undefined || v === null || v === '';
const en = (n: number): string => n.toLocaleString('en-US');

/** A received text, quoted and cut to 40 characters (engine core/errors.ts). */
export function quote(text: string): string {
  return text.length > 40 ? `${JSON.stringify(text.slice(0, 40))} (cut short)` : JSON.stringify(text);
}

/** A received value in plain words, short whatever its size (engine core/errors.ts). */
function describe(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (typeof v === 'string') return `the text ${quote(v)}`;
  if (typeof v === 'number') return `the number ${String(v)}`;
  if (typeof v === 'boolean') return `the value ${String(v)}`;
  if (Array.isArray(v)) return 'a list';
  return typeof v === 'object' ? 'an object' : `a ${typeof v}`;
}

/** A required field's message: missing, or something other than `what` (engine core/validate.ts). */
const need = (path: string, what: string, v: unknown): string =>
  absent(v) ? `${path} is missing: it must be ${what}.` : `${path} must be ${what}, not ${describe(v)}.`;

/** Up to 20 names, quoted, then how many more. */
function listNames(names: readonly string[]): string {
  if (names.length === 0) return 'none';
  const shown = names.slice(0, LISTED_NAMES).map(quote).join(', ');
  return names.length > LISTED_NAMES ? `${shown}, and ${en(names.length - LISTED_NAMES)} more` : shown;
}

/** Longest name a near-miss suggestion is computed for: real typos are short, and the cost is quadratic. */
const NEAREST_MAX = 64;
/** Most candidates compared per suggestion. */
const NEAREST_CANDIDATES = 200;

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/**
 * The closest candidate within a small edit distance, or null. Bounded: names
 * over 64 characters get no suggestion, candidates whose length alone puts them
 * out of reach are skipped, and at most 200 are compared, so a config of huge
 * or numerous names costs no more than a short one.
 */
function nearest(name: string, candidates: readonly string[]): string | null {
  if (name.length > NEAREST_MAX) return null;
  const key = name.toLowerCase().replace(/[-_\s]/g, '');
  const reach = Math.max(2, Math.floor(name.length / 3));
  let best: string | null = null;
  let bestScore = Infinity;
  let compared = 0;
  for (const c of candidates) {
    if (c.length > NEAREST_MAX || Math.abs(c.length - key.length) > reach) continue;
    if (++compared > NEAREST_CANDIDATES) break;
    const score = editDistance(key, c.toLowerCase());
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best !== null && bestScore <= reach ? best : null;
}

/** The roles as the engine reads them, when they can be read: for the question checks. */
interface ReadRoles {
  measures: string[];
  dimensions: string[];
}

interface Ctx {
  issues: ValidationIssue[];
  roles: ReadRoles | null;
  /** Suggestions computed per name, so repeated presets cost one lookup. */
  suggested: Map<string, string | null>;
}

function suggest(ctx: Ctx, name: string, candidates: readonly string[], scope: string): string | null {
  const k = `${scope}\u0000${name}`;
  if (!ctx.suggested.has(k)) {
    // Past the listing cap a suggestion is never shown, so it is not computed either.
    ctx.suggested.set(k, ctx.suggested.size < MAX_ISSUES_PER_RULE * 4 ? nearest(name, candidates) : null);
  }
  return ctx.suggested.get(k) ?? null;
}

/** A name a saved project holds: text of at most 1,000 characters (component project.ts `name`). */
function checkNameLength(ctx: Ctx, v: string, path: string): void {
  if (v.length > MAX_NAME_LENGTH) {
    ctx.issues.push({
      severity: 'error',
      rule: 'name-too-long',
      path,
      message: `${path} is ${en(v.length)} characters long; at most 1,000 are allowed.`,
    });
  }
}

/** Fields the engine and the component never read: a typo leaves the intended setting unset. */
function checkFields(ctx: Ctx, o: AnyObj, path: string, known: readonly string[], skip: readonly string[] = []): void {
  for (const key of Object.keys(o)) {
    if (known.includes(key) || skip.includes(key)) continue;
    const at = `${path}.${key.length > 40 ? `${key.slice(0, 40)}...` : key}`;
    if (key === '__proto__') {
      ctx.issues.push({
        severity: 'error',
        rule: 'field-not-allowed',
        path: at,
        message: `${at} is not a field a project can have, so a run that reads it is refused.`,
      });
      continue;
    }
    const near = suggest(ctx, key, known, path);
    ctx.issues.push({
      severity: 'warning',
      rule: 'unknown-field',
      path: at,
      message: `${path} has no field ${quote(key)}, so it is ignored.`,
      ...(near ? { fix: `Did you mean \`${near}\`?` } : {}),
    });
  }
}

export function validateThesisConfig(config: unknown): ValidationResult {
  const issues = createIssueList<ValidationIssue>();

  if (!isObject(config)) {
    issues.push({
      severity: 'error',
      rule: 'config-not-object',
      path: '',
      message: 'Config must be an object of <apex-thesis> properties, such as {roles, question, mode}.',
    });
    return finalizeIssues(issues);
  }

  const ctx: Ctx = { issues, roles: null, suggested: new Map() };
  const rowsRefused = (path: string): ValidationIssue => ({
    severity: 'error',
    rule: 'data-not-accepted',
    path,
    message:
      `This tool never takes rows${path === 'data' ? '' : `, and \`${path}\` looks like them`}. Leave it out: set \`data\` on the element in your own code (an array of records, or CSV text). Everything else is checked without it.`,
    fix: `Remove \`${path}\` from the config you send here.`,
  });

  if (!unset(config.data)) issues.push(rowsRefused('data'));

  const presentable = (SETTABLE as readonly string[]).filter((k) => k !== 'data');
  for (const key of Object.keys(config)) {
    if ((SETTABLE as readonly string[]).includes(key) || ELEMENT_PROPS.has(key) || key.startsWith('aria')) continue;
    const shown = quote(key);
    const value = config[key];
    if ((READ_ONLY as readonly string[]).includes(key)) {
      issues.push({
        severity: 'error',
        rule: 'read-only-property',
        path: key,
        message: `\`${key}\` has only a getter: it reports state and is never set. Assigning it throws in strict-mode code (any ES module).`,
        fix: `Remove \`${key}\`; read it from the element after \`thesis-run-complete\` instead.`,
      });
      continue;
    }
    if (ROWS_LIKE.has(key.toLowerCase().replace(/[-_\s]/g, '')) && (Array.isArray(value) || typeof value === 'string')) {
      // Never read further, never echoed.
      issues.push(rowsRefused(key.length > 40 ? `${key.slice(0, 40)}...` : key));
      continue;
    }
    if (/licen[cs]e/i.test(key)) {
      issues.push({
        severity: 'warning',
        rule: 'unknown-property',
        path: key.slice(0, 40),
        message: `<apex-thesis> has no ${shown} property: the licence key is set once for the page, never on the element.`,
        fix: "import {ApexThesis} from 'apex-thesis'; ApexThesis.setLicense(key), with the key from your configuration.",
      });
      continue;
    }
    const near = suggest(ctx, key, presentable, '');
    issues.push({
      severity: 'warning',
      rule: 'unknown-property',
      path: key.length > 40 ? `${key.slice(0, 40)}...` : key,
      message: `<apex-thesis> has no ${shown} property, so it is ignored.`,
      ...(near ? { fix: `Did you mean \`${near}\`?` } : {}),
    });
  }

  const mode = config.mode === 'analyst' ? 'analyst' : 'answers';
  checkEnumerated(config, issues);
  if (!unset(config.manual) && typeof config.manual !== 'boolean') {
    issues.push({
      severity: 'warning',
      rule: 'manual-not-boolean',
      path: 'manual',
      message: `\`manual\` is read as true or false by its truthiness, so ${describe(config.manual)} turns manual mode ${config.manual ? 'on' : 'off'}.`,
      fix: 'Set `manual` to true or false.',
    });
  }
  if (!unset(config.locale)) {
    const locale = config.locale;
    let valid = typeof locale === 'string' && locale.length <= 100;
    if (valid) {
      try {
        Intl.getCanonicalLocales(locale as string);
      } catch {
        valid = false;
      }
    }
    if (!valid) {
      issues.push({
        severity: 'warning',
        rule: 'locale-invalid',
        path: 'locale',
        message: `\`locale\` takes a BCP 47 language tag such as "de-DE"; ${describe(locale)} is not one, so numbers and plurals may not read as intended.`,
      });
    }
  }
  if (!unset(config.localeText) && !isObject(config.localeText)) {
    issues.push({
      severity: 'warning',
      rule: 'locale-text-not-object',
      path: 'localeText',
      message: `\`localeText\` overrides the component's words as an object keyed by message name; ${describe(config.localeText)} is ignored.`,
    });
  }
  if (config.view === 'board' && config.board === 'off') {
    issues.push({
      severity: 'warning',
      rule: 'view-ignored',
      path: 'view',
      message: '`view: "board"` is ignored while `board` is "off": there is no board to show.',
    });
  }

  ctx.roles = checkRoles(ctx, config.roles, mode);

  const hasQuestion = !unset(config.question);
  const presets = checkPresets(ctx, config.questions, hasQuestion);
  if (hasQuestion) checkQuestion(ctx, config.question, 'question');
  if (hasQuestion && presets > 0) {
    issues.push({
      severity: 'warning',
      rule: 'question-overrides-questions',
      path: 'questions',
      message: '`question` wins over `questions`: while it is set the preset questions are never picked or shown.',
      fix: 'Set one of them: `question` for a fixed question, `questions` to let end users pick.',
    });
  }
  if (!hasQuestion && presets === 0 && mode === 'answers') {
    issues.push({
      severity: 'warning',
      rule: 'question-missing',
      path: 'question',
      message:
        'In Answers mode nothing runs without a question: set `question` (with a `decision`), or offer `questions` for end users to pick from. Analyst mode lets a person state one.',
    });
  }

  checkOptions(ctx, config.options);
  checkDatasetOptions(ctx, config.datasetOptions);

  return finalizeIssues(issues);
}

function checkEnumerated(config: AnyObj, issues: ValidationIssue[]): void {
  for (const [prop, values] of Object.entries(ENUMERATED)) {
    const v = config[prop];
    if (unset(v) || values.includes(v as string)) continue;
    issues.push({
      severity: 'warning',
      rule: 'value-not-allowed',
      path: prop,
      message: `\`${prop}\` takes ${values.map((x) => `"${x}"`).join(' or ')}; ${describe(v)} reads as the default, "${values[0]}".`,
    });
  }
}

/** Roles as createDataset and readInputs read them; returns them when readable, for the question checks. */
function checkRoles(ctx: Ctx, raw: unknown, mode: 'answers' | 'analyst'): ReadRoles | null {
  const { issues } = ctx;
  if (unset(raw)) {
    if (mode === 'answers') {
      issues.push({
        severity: 'warning',
        rule: 'roles-missing',
        path: 'roles',
        message:
          'In Answers mode nothing is analysed until `roles` says what each column means. The engine never guesses roles; Analyst mode suggests them for a person to confirm.',
        fix: "Set roles, for example {time: 'date', measures: ['revenue'], dimensions: ['segment']}.",
      });
    }
    return null;
  }
  if (!isObject(raw) || absent(raw.measures)) {
    issues.push({
      severity: 'error',
      rule: 'roles-no-measure',
      path: 'roles',
      message: 'Declare roles with at least one measure: {measures: ["revenue"]}.',
    });
    return null;
  }
  checkFields(ctx, raw, 'roles', KNOWN.roles);
  let readable = true;
  const list = (key: 'measures' | 'dimensions' | 'drivers'): string[] => {
    const v = raw[key];
    if (absent(v)) return [];
    if (!Array.isArray(v) || !v.every((n) => typeof n === 'string')) {
      issues.push({
        severity: 'error',
        rule: 'roles-not-column-names',
        path: `roles.${key}`,
        message: `roles.${key} must be an array of column names, for example ["revenue"].`,
      });
      readable = false;
      return [];
    }
    (v as string[]).forEach((n, i) => checkNameLength(ctx, n, `roles.${key}[${i}]`));
    return [...new Set(v as string[])];
  };
  const one = (key: 'time' | 'entity'): string | undefined => {
    const v = raw[key];
    if (absent(v)) return undefined;
    if (typeof v !== 'string') {
      issues.push({
        severity: 'error',
        rule: 'roles-not-column-names',
        path: `roles.${key}`,
        message: `roles.${key} must be a column name.`,
      });
      readable = false;
      return undefined;
    }
    checkNameLength(ctx, v, `roles.${key}`);
    return v;
  };
  const measures = list('measures');
  if (readable && measures.length === 0) {
    issues.push({
      severity: 'error',
      rule: 'roles-no-measure',
      path: 'roles.measures',
      message: 'Declare at least one measure: the numeric column a question can be about.',
    });
    readable = false;
  }
  const dimensions = list('dimensions');
  const drivers = list('drivers');
  const time = one('time');
  const entity = one('entity');
  if (!readable) return null;

  const named: Array<[string, string | undefined]> = [
    ['time', time],
    ['entity', entity],
    ...measures.map((m) => ['measure', m] as [string, string]),
    ...dimensions.map((d) => ['dimension', d] as [string, string]),
    ...drivers.map((d) => ['driver', d] as [string, string]),
  ];
  const used = new Map<string, string>();
  for (const [role, col] of named) {
    if (col === undefined) continue;
    const prev = used.get(col);
    if (prev && prev !== role) {
      issues.push({
        severity: 'error',
        rule: 'roles-column-two-roles',
        path: 'roles',
        message: `${quote(col)} is declared as both ${prev} and ${role}. Give each column one role.`,
      });
    } else used.set(col, role);
  }
  return { measures, dimensions };
}

/** The key load() matches a preset's question by, besides its id (component sameQuestion). */
function questionKey(q: unknown): string {
  if (!isObject(q)) return '';
  const filter = Array.isArray(q.filter) ? q.filter.map((f) => (isObject(f) ? [f.column, f.value] : f)) : [];
  return JSON.stringify([q.decision, q.metric ?? null, q.grain ?? null, q.window ?? null, q.materiality ?? null, q.expected ?? null, filter]);
}

/** Checks `questions`; returns how many presets it holds (0 when unset or not a list). */
function checkPresets(ctx: Ctx, raw: unknown, hasQuestion: boolean): number {
  const { issues } = ctx;
  if (unset(raw)) return 0;
  if (!Array.isArray(raw)) {
    issues.push({
      severity: 'error',
      rule: 'questions-not-array',
      path: 'questions',
      message: `\`questions\` must be a list of preset questions, {id?, label, question}, not ${describe(raw)}.`,
    });
    return 0;
  }
  // The picker renders every label once there is more than one preset and no `question`.
  const pickerShown = raw.length > 1 && !hasQuestion;
  const seen = new Map<string, { at: number; key: string }>();
  for (let i = 0; i < raw.length; i++) {
    const p: unknown = raw[i];
    const at = `questions[${i}]`;
    if (!isObject(p)) {
      issues.push({ severity: 'error', rule: 'preset-invalid', path: at, message: `${at} must be a preset {id?, label, question}, not ${describe(p)}.` });
      continue;
    }
    checkFields(ctx, p, at, KNOWN.preset);
    const hasId = !absent(p.id);
    if (hasId && typeof p.id !== 'string') {
      issues.push({
        severity: 'error',
        rule: 'preset-invalid',
        path: `${at}.id`,
        message: `${at}.id must be text, not ${describe(p.id)}: it is reported in thesis-run-start and saved in a project, so a run of this preset is refused.`,
      });
    } else if (typeof p.id === 'string') checkNameLength(ctx, p.id, `${at}.id`);

    if (typeof p.label === 'string') {
      if (!p.label.trim()) {
        issues.push({
          severity: 'warning',
          rule: 'preset-label-blank',
          path: `${at}.label`,
          message: `${at}.label is blank, so end users have nothing to pick this question by.`,
        });
      }
      // Without an id the label stands in for it, and a project holds it as a name.
      if (!hasId) checkNameLength(ctx, p.label, `${at}.label`);
    } else if (pickerShown || !hasId) {
      issues.push({
        severity: 'error',
        rule: 'preset-invalid',
        path: `${at}.label`,
        message: pickerShown
          ? `${at}.label must be the text end users pick the question by, such as "Did weekly revenue move?": the question picker cannot render without it.`
          : `${at}.label must be text: with no id the label stands in for it, and a run of this preset is refused without one.`,
      });
    } else {
      issues.push({
        severity: 'warning',
        rule: 'preset-label-missing',
        path: `${at}.label`,
        message: `${at} has no label. It runs while it is the only preset, but the picker cannot render once there is another.`,
        fix: 'Give every preset a `label`.',
      });
    }

    checkQuestion(ctx, p.question, `${at}.question`);

    const key = typeof p.id === 'string' ? p.id : !hasId && typeof p.label === 'string' ? p.label : null;
    if (key === null) continue;
    const qKey = questionKey(p.question);
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, { at: i, key: qKey });
      continue;
    }
    const kind = typeof p.id === 'string' ? 'id' : 'label';
    issues.push({
      severity: 'warning',
      rule: 'preset-id-duplicate',
      path: at,
      message:
        `${at} has the same ${kind} as questions[${first.at}]. A preset is reported by its id (else its label) in thesis-run-start and in a saved project's presetId, so the host cannot tell these two apart` +
        (first.key === qKey
          ? ', and as they ask the same question too, loading a project saved under either picks questions[' + first.at + '].'
          : '; a load still tells them apart by their questions.'),
      fix: 'Give every preset its own `id`.',
    });
  }
  return raw.length;
}

/** validateQuestion, what resolveQuestion checks against the roles alone, and readInputs' question reader. */
function checkQuestion(ctx: Ctx, q: unknown, path: string): void {
  const { issues, roles } = ctx;
  if (!isObject(q) || typeof q.decision !== 'string' || !q.decision.trim()) {
    issues.push({
      severity: 'error',
      rule: 'question-no-decision',
      path: isObject(q) ? `${path}.decision` : path,
      message: `State the decision this analysis informs (${path}.decision). No test runs without one.`,
      fix: "For example {decision: 'Should we adjust the sales plan?', metric: 'revenue'}.",
    });
    return;
  }
  checkFields(ctx, q, path, KNOWN.question);
  const length = q.decision.trim().length;
  if (length > MAX_DECISION_LENGTH) {
    issues.push({
      severity: 'error',
      rule: 'question-decision-too-long',
      path: `${path}.decision`,
      message: `${path}.decision is ${en(length)} characters long, counted in UTF-16 code units as JavaScript counts them; state the decision in at most ${en(MAX_DECISION_LENGTH)}.`,
    });
  }
  if (CONTROLS.test(q.decision)) {
    issues.push({
      severity: 'error',
      rule: 'question-decision-controls',
      path: `${path}.decision`,
      message: `${path}.decision holds control characters; only tabs and line breaks are allowed.`,
      fix: 'Remove the control characters.',
    });
  }

  const metric = q.metric;
  if (!absent(metric) && typeof metric !== 'string') {
    issues.push({
      severity: 'error',
      rule: 'question-metric-invalid',
      path: `${path}.metric`,
      message: `${path}.metric must be the name of a declared measure, not ${describe(metric)}.`,
    });
  } else if (typeof metric === 'string') {
    checkNameLength(ctx, metric, `${path}.metric`);
    if (roles && !roles.measures.includes(metric)) {
      const near = suggest(ctx, metric, roles.measures, 'measures');
      issues.push({
        severity: 'error',
        rule: 'question-metric-invalid',
        path: `${path}.metric`,
        message: `${quote(metric)} is not a declared measure. Declared measures: ${listNames(roles.measures)}.`,
        ...(near ? { fix: `Did you mean ${quote(near)}?` } : {}),
      });
    }
  }

  const grain = q.grain;
  const grainOk = absent(grain) || (GRAINS as readonly unknown[]).includes(grain);
  if (!grainOk) {
    issues.push({
      severity: 'error',
      rule: 'question-grain-invalid',
      path: `${path}.grain`,
      message: `${path}.grain must be day, week or month, not ${describe(grain)}.`,
    });
  }

  const window = q.window;
  if (!absent(window)) {
    if (typeof window !== 'number' || !Number.isFinite(window)) {
      issues.push({
        severity: 'error',
        rule: 'question-window-invalid',
        path: `${path}.window`,
        message: `${path}.window must be a number of periods, such as 8, not ${describe(window)}.`,
      });
    } else {
      const whole = Math.floor(window);
      // At day grain the engine tests whole weeks: the window rounds up to a multiple of 7.
      const tested = grainOk && grain === 'day' && whole >= MIN_WINDOW ? Math.ceil(whole / 7) * 7 : whole;
      if (tested > MAX_WINDOW && whole <= MAX_WINDOW) {
        issues.push({
          severity: 'error',
          rule: 'question-window-invalid',
          path: `${path}.window`,
          message: `${path}.window is ${en(window)} days, which rounds up to ${en(tested)} days to hold whole weeks; a window may hold at most ${en(MAX_WINDOW)}.`,
        });
      } else if (window > MAX_WINDOW || window < MIN_WINDOW) {
        // The engine floors (so 2.5 is under 3); readInputs checks the number as written (so 10000.5 is over).
        issues.push({
          severity: 'error',
          rule: 'question-window-invalid',
          path: `${path}.window`,
          message: `${path}.window must be a number of periods from 3 to 10,000, not ${describe(window)}.`,
        });
      }
    }
  }

  const materiality = q.materiality;
  if (!absent(materiality) && (typeof materiality !== 'number' || !(materiality >= 0 && materiality < 1))) {
    issues.push({
      severity: 'error',
      rule: 'question-materiality-invalid',
      path: `${path}.materiality`,
      message:
        typeof materiality === 'number'
          ? `${path}.materiality is a fraction between 0 and 1, for example 0.05, not ${describe(materiality)}.`
          : `${path}.materiality must be a number, a fraction such as 0.05 for 5%, not ${describe(materiality)}.`,
    });
  }

  const expected = q.expected;
  if (!absent(expected) && expected !== 'up' && expected !== 'down') {
    issues.push({
      severity: 'error',
      rule: 'question-expected-invalid',
      path: `${path}.expected`,
      message: `${path}.expected must be up or down, or left out, not ${describe(expected)}.`,
    });
  }

  checkFilter(ctx, q.filter, `${path}.filter`);
}

/** checkFilter, assertFilter's column check, readInputs' filter reader, and values that can never match. */
function checkFilter(ctx: Ctx, v: unknown, path: string): void {
  const { issues, roles } = ctx;
  if (absent(v)) return;
  if (!Array.isArray(v)) {
    issues.push({ severity: 'error', rule: 'filter-invalid', path, message: `${path} must be a list of {column, value} pairs, not ${describe(v)}.` });
    return;
  }
  const seen = new Map<string, number>();
  for (let i = 0; i < v.length; i++) {
    const f: unknown = v[i];
    const at = `${path}[${i}]`;
    if (!isObject(f)) {
      issues.push({ severity: 'error', rule: 'filter-invalid', path: at, message: `${at} must be a {column, value} pair, not ${describe(f)}.` });
      continue;
    }
    checkFields(ctx, f, at, KNOWN.filter);
    const { column, value } = f;
    if (typeof column !== 'string') {
      issues.push({ severity: 'error', rule: 'filter-invalid', path: `${at}.column`, message: need(`${at}.column`, 'the name of a declared dimension', column) });
    } else checkNameLength(ctx, column, `${at}.column`);
    if (typeof value !== 'string') {
      issues.push({
        severity: 'error',
        rule: 'filter-invalid',
        path: `${at}.value`,
        message:
          typeof value === 'number'
            ? `${at}.value must be text, the value as it appears in the data, not ${describe(value)} (write it as "${String(value)}").`
            : need(`${at}.value`, 'text, the value as it appears in the data', value),
      });
    } else {
      checkNameLength(ctx, value, `${at}.value`);
      // The engine stores a dimension's cells trimmed, and blank cells as the label "(missing)".
      if (!value.trim()) {
        issues.push({
          severity: 'error',
          rule: 'filter-value-never-matches',
          path: `${at}.value`,
          message: `${at}.value is blank, and no cell is: the engine reads a blank cell as "(missing)".`,
          fix: 'Write "(missing)" to keep the records without a value.',
        });
      } else if (value !== value.trim()) {
        issues.push({
          severity: 'error',
          rule: 'filter-value-never-matches',
          path: `${at}.value`,
          message: `${at}.value ${quote(value)} has spaces at its ends, and the engine trims every cell, so no record matches it.`,
          fix: `Write it as ${quote(value.trim())}.`,
        });
      }
    }
    if (typeof column !== 'string') continue;
    const first = seen.get(column);
    if (first !== undefined) {
      issues.push({
        severity: 'error',
        rule: 'filter-column-repeated',
        path: at,
        message: `${at} repeats the column ${quote(column)} of ${path}[${first}]: a population takes one value per column.`,
      });
      continue;
    }
    seen.set(column, i);
    if (roles && !roles.dimensions.includes(column)) {
      issues.push({
        severity: 'error',
        rule: 'filter-column-not-dimension',
        path: `${at}.column`,
        message: `Filter column ${quote(column)} is not a declared dimension. Declared: ${listNames(roles.dimensions)}.`,
        fix: `Add ${quote(column)} to roles.dimensions, or filter on a declared dimension.`,
      });
    }
  }
}

/** validateEngineOptions, the ranges resolveOptions checks, and readInputs' options reader. */
function checkOptions(ctx: Ctx, o: unknown): void {
  if (unset(o)) return;
  const bad = (path: string, message: string): void => {
    ctx.issues.push({ severity: 'error', rule: 'options-invalid', path, message });
  };
  if (!isObject(o)) return bad('options', `options must be an object such as {now: Date.UTC(2026, 0, 31)}, not ${describe(o)}.`);
  checkFields(ctx, o, 'options', KNOWN.options);
  if (!absent(o.now) && (!Number.isSafeInteger(o.now) || Math.abs(o.now as number) > MAX_DATE))
    bad('options.now', `options.now must be a date in whole UTC milliseconds, such as Date.UTC(2026, 0, 31), not ${describe(o.now)}.`);
  if (!absent(o.seed) && !Number.isSafeInteger(o.seed))
    bad('options.seed', `options.seed must be a whole number no further from 0 than 9,007,199,254,740,991, not ${describe(o.seed)}.`);
  if (!absent(o.resamples) && (typeof o.resamples !== 'number' || !Number.isFinite(o.resamples) || o.resamples < 100 || o.resamples > 100_000))
    bad('options.resamples', `options.resamples must be a number from 100 to 100000, not ${describe(o.resamples)}.`);
  if (!absent(o.alpha) && (typeof o.alpha !== 'number' || !(o.alpha > 0 && o.alpha < 1)))
    bad('options.alpha', `options.alpha is a false-discovery rate strictly between 0 and 1, for example 0.1, not ${describe(o.alpha)}.`);
  if (!absent(o.scanAssociations) && typeof o.scanAssociations !== 'boolean')
    bad('options.scanAssociations', `options.scanAssociations must be true or false, not ${describe(o.scanAssociations)}.`);
}

/** createDataset's checks on its options that need no rows, and readInputs' datasetOptions reader. */
function checkDatasetOptions(ctx: Ctx, o: unknown): void {
  const { issues } = ctx;
  if (unset(o)) return;
  const bad = (path: string, message: string): void => {
    issues.push({ severity: 'error', rule: 'dataset-options-invalid', path, message });
  };
  if (!isObject(o)) return bad('datasetOptions', `datasetOptions must be an object such as {name: 'orders'}, not ${describe(o)}.`);
  checkFields(ctx, o, 'datasetOptions', KNOWN.datasetOptions, ['roles']);
  if ('roles' in o) {
    issues.push({
      severity: 'warning',
      rule: 'dataset-options-roles',
      path: 'datasetOptions.roles',
      message: 'Roles go in the `roles` property, which replaces any `datasetOptions.roles`: set there, they are never used.',
      fix: 'Move them to `roles`.',
    });
  }
  if (!absent(o.name)) {
    if (typeof o.name !== 'string') bad('datasetOptions.name', `datasetOptions.name must be text, not ${describe(o.name)}.`);
    else checkNameLength(ctx, o.name, 'datasetOptions.name');
  }
  if (!absent(o.types)) {
    if (!isObject(o.types)) bad('datasetOptions.types', 'types must map column names to number, date, string or boolean.');
    else
      for (const [name, type] of Object.entries(o.types)) {
        const at = `datasetOptions.types.${name.length > 40 ? `${name.slice(0, 40)}...` : name}`;
        if (name === '__proto__') {
          issues.push({ severity: 'error', rule: 'field-not-allowed', path: at, message: `${at} is not a column name a project can have.` });
          continue;
        }
        checkNameLength(ctx, name, at);
        if (!(COLUMN_TYPES as readonly unknown[]).includes(type))
          bad(at, `types[${quote(name)}] is ${describe(type)}. Use number, date, string or boolean.`);
      }
  }
  // The engine reads only undefined as left out here: null is refused.
  if (o.dateOrder !== undefined && o.dateOrder !== 'mdy' && o.dateOrder !== 'dmy')
    bad('datasetOptions.dateOrder', `dateOrder is ${quote(String(o.dateOrder))}. Use "mdy" (month first) or "dmy" (day first).`);
  if (!absent(o.csv)) {
    if (!isObject(o.csv)) bad('datasetOptions.csv', `datasetOptions.csv must be CSV options, such as {delimiter: ';'}, not ${describe(o.csv)}.`);
    else {
      checkFields(ctx, o.csv, 'datasetOptions.csv', KNOWN.csv);
      const d = o.csv.delimiter;
      if (!absent(d) && (typeof d !== 'string' || d.length !== 1 || d === '"' || d === '\n' || d === '\r'))
        bad('datasetOptions.csv.delimiter', `datasetOptions.csv.delimiter must be one character other than a quote or a line break, not ${describe(d)}.`);
    }
  }
}
