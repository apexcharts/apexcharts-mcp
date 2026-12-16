import { describe, expect, it } from 'vitest';

import { MAX_ISSUES_PER_RULE } from '@apexcharts-mcp/core';

import { ENUMERATED, READ_ONLY, SETTABLE, validateThesisConfig } from '../src/validateConfig.js';

const ROLES = { time: 'date', measures: ['revenue', 'units'], dimensions: ['segment', 'region'], entity: 'customer_id' };
const QUESTION = { decision: 'Should we adjust the sales plan?', metric: 'revenue' };
const valid = (over: Record<string, unknown> = {}) => ({ roles: ROLES, question: QUESTION, ...over });

const rules = (config: unknown) => validateThesisConfig(config).issues.map((i) => i.rule);
const issue = (config: unknown, rule: string) => validateThesisConfig(config).issues.find((i) => i.rule === rule);

describe('a well-formed config', () => {
  it('has no issues', () => {
    const result = validateThesisConfig(
      valid({
        questions: [],
        options: { now: Date.UTC(2026, 0, 31), seed: 11, resamples: 2000, alpha: 0.1, scanAssociations: false },
        datasetOptions: { name: 'orders', types: { region: 'string' }, dateOrder: 'dmy', csv: { delimiter: ';' } },
        mode: 'analyst',
        theme: 'dark',
        locale: 'de-DE',
        localeText: { run: 'Erneut' },
        manual: false,
        worker: 'off',
        charts: 'auto',
        board: 'auto',
        view: 'board',
      }),
    );
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('accepts the README quick start and a full question', () => {
    expect(rules({ roles: { time: 'date', measures: ['revenue'], dimensions: ['segment', 'region'] }, question: QUESTION })).toEqual([]);
    const full = {
      decision: 'Should we revise the forecast?',
      metric: 'units',
      grain: 'month',
      window: 3,
      materiality: 0,
      expected: 'down',
      filter: [{ column: 'segment', value: 'Enterprise' }, { column: 'region', value: '(missing)' }],
    };
    expect(rules(valid({ question: full }))).toEqual([]);
    // Optional fields may be null, as a resolved question writes them.
    expect(rules(valid({ question: { ...QUESTION, grain: null, window: null, expected: null, filter: null } }))).toEqual([]);
  });

  it('accepts unset values the element reads as its defaults: undefined, null and ""', () => {
    expect(rules(valid({ mode: null, theme: '', locale: '', manual: '', localeText: null, data: null }))).toEqual([]);
    expect(rules(valid({ data: '', options: '', datasetOptions: '', questions: '', localeText: '' }))).toEqual([]);
    // question: '' is no question, so the presets run and nothing overrides them.
    expect(rules({ roles: ROLES, question: '', questions: [{ id: 'a', label: 'A', question: QUESTION }] })).toEqual([]);
    expect(rules({ roles: '', question: QUESTION })).toEqual(['roles-missing']);
  });

  it('does not report the properties every element has', () => {
    expect(rules(valid({ id: 'thesis', lang: 'de', dir: 'rtl', hidden: false, className: 'x', ariaLabel: 'Analysis' }))).toEqual([]);
  });
});

describe('the rows', () => {
  it('refuses data without reading or echoing it', () => {
    const secret = 'customer-42-secret';
    const result = validateThesisConfig(valid({ data: [{ customer_id: secret, revenue: 1 }] }));
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.rule)).toEqual(['data-not-accepted']);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('refuses CSV text too', () => {
    expect(rules(valid({ data: 'date,revenue\n2026-01-01,5' }))).toEqual(['data-not-accepted']);
  });

  it('refuses rows under another name, and never suggests sending data', () => {
    for (const key of ['rows', 'records', 'Data', 'dataset', 'csv']) {
      const result = validateThesisConfig(valid({ [key]: [{ customer_id: 'secret-7' }] }));
      expect(result.issues.map((i) => i.rule), key).toEqual(['data-not-accepted']);
      expect(JSON.stringify(result)).not.toContain('secret-7');
    }
    expect(issue(valid({ dta: true }), 'unknown-property')?.fix ?? '').not.toContain('`data`');
  });
});

describe('properties', () => {
  it('lists every settable and read-only property of apex-thesis 0.1.0', () => {
    expect(SETTABLE).toHaveLength(15);
    expect(READ_ONLY).toHaveLength(6);
  });

  it('flags unknown properties with the nearest name', () => {
    const i = issue(valid({ datasetOption: {} }), 'unknown-property');
    expect(i?.severity).toBe('warning');
    expect(i?.fix).toContain('datasetOptions');
  });

  it('points a licence key at setLicense', () => {
    expect(issue(valid({ licenseKey: 'x' }), 'unknown-property')?.fix).toContain('ApexThesis.setLicense');
  });

  it('refuses read-only properties', () => {
    for (const key of READ_ONLY) expect(issue(valid({ [key]: null }), 'read-only-property')?.severity).toBe('error');
  });

  it('warns on enumerated values that fall back to the default', () => {
    for (const [prop, values] of Object.entries(ENUMERATED)) {
      expect(rules(valid({ [prop]: values[1] }))).toEqual([]);
      const i = issue(valid({ [prop]: 'bogus' }), 'value-not-allowed');
      expect(i?.path).toBe(prop);
      expect(i?.message).toContain(`"${values[0]}"`);
    }
  });

  it('warns that a non-boolean manual is read by truthiness', () => {
    expect(issue(valid({ manual: 'false' }), 'manual-not-boolean')?.message).toContain('turns manual mode on');
    expect(issue(valid({ manual: 0 }), 'manual-not-boolean')?.message).toContain('off');
  });

  it('checks locale and localeText', () => {
    expect(rules(valid({ locale: 'not a tag!' }))).toEqual(['locale-invalid']);
    expect(rules(valid({ locale: 'x'.repeat(100_000) }))).toEqual(['locale-invalid']);
    expect(rules(valid({ locale: 5 }))).toEqual(['locale-invalid']);
    expect(rules(valid({ localeText: 'Deutsch' }))).toEqual(['locale-text-not-object']);
  });

  it('warns that view is ignored while the board is off', () => {
    expect(rules(valid({ view: 'board', board: 'off' }))).toEqual(['view-ignored']);
    expect(rules(valid({ view: 'workflow', board: 'off' }))).toEqual([]);
  });

  it('rejects a config that is not an object', () => {
    expect(rules([])).toEqual(['config-not-object']);
    expect(rules('roles')).toEqual(['config-not-object']);
  });
});

describe('roles', () => {
  it('warns when missing in Answers mode only', () => {
    expect(rules({ question: QUESTION })).toEqual(['roles-missing']);
    expect(rules({ question: QUESTION, mode: 'analyst' })).toEqual([]);
  });

  it('needs at least one measure', () => {
    expect(rules(valid({ roles: {} }))).toEqual(['roles-no-measure']);
    expect(rules(valid({ roles: { measures: [] } }))).toEqual(['roles-no-measure']);
    expect(rules(valid({ roles: 'revenue' }))).toEqual(['roles-no-measure']);
  });

  it('needs column names', () => {
    expect(rules(valid({ roles: { measures: 'revenue' } }))).toEqual(['roles-not-column-names']);
    expect(rules(valid({ roles: { measures: ['revenue'], dimensions: [1] } }))).toEqual(['roles-not-column-names']);
    expect(rules(valid({ roles: { measures: ['revenue'], time: ['date'] } }))).toEqual(['roles-not-column-names']);
  });

  it('caps column names at 1,000 characters, as a saved project does', () => {
    expect(rules(valid({ roles: { ...ROLES, measures: ['revenue', 'x'.repeat(1001)] } }))).toEqual(['name-too-long']);
    expect(rules(valid({ roles: { ...ROLES, measures: ['revenue', 'x'.repeat(1000)] } }))).toEqual([]);
  });

  it('warns on fields the engine never reads', () => {
    const i = issue(valid({ roles: { measures: ['revenue'], dimension: ['segment'] } }), 'unknown-field');
    expect(i?.path).toBe('roles.dimension');
    expect(i?.fix).toContain('dimensions');
    expect(issue(valid({ question: { ...QUESTION, measure: 'units' } }), 'unknown-field')?.path).toBe('question.measure');
  });

  it('gives each column one role, but a column repeated in one list is fine', () => {
    expect(rules(valid({ roles: { measures: ['revenue'], dimensions: ['revenue'] } }))).toContain('roles-column-two-roles');
    expect(rules(valid({ roles: { measures: ['revenue', 'revenue'] } }))).toEqual([]);
  });
});

describe('question', () => {
  it('needs a decision (Gate 1)', () => {
    for (const question of [{}, { decision: '   ' }, { decision: 5 }, 'revenue', []]) {
      expect(rules(valid({ question }))).toEqual(['question-no-decision']);
    }
  });

  it('warns when there is nothing to answer in Answers mode', () => {
    expect(rules({ roles: ROLES })).toEqual(['question-missing']);
    expect(rules({ roles: ROLES, mode: 'analyst' })).toEqual([]);
  });

  it('caps the decision at 2,000 UTF-16 code units after trimming', () => {
    expect(rules(valid({ question: { decision: ` ${'a'.repeat(2000)} ` } }))).toEqual([]);
    expect(rules(valid({ question: { decision: 'a'.repeat(2001) } }))).toEqual(['question-decision-too-long']);
    expect(rules(valid({ question: { decision: '😀'.repeat(1001) } }))).toEqual(['question-decision-too-long']);
  });

  it('refuses control characters in the decision, but not tabs and line breaks', () => {
    expect(rules(valid({ question: { decision: 'Adjust\u0007 plan?' } }))).toEqual(['question-decision-controls']);
    expect(rules(valid({ question: { decision: 'Adjust\tthe\r\nplan?\u007f' } }))).toEqual([]);
  });

  it('needs the metric to be a declared measure', () => {
    expect(issue(valid({ question: { ...QUESTION, metric: 'Revenue' } }), 'question-metric-invalid')?.fix).toContain('"revenue"');
    expect(rules(valid({ question: { ...QUESTION, metric: 5 } }))).toEqual(['question-metric-invalid']);
    // Without readable roles the name cannot be checked.
    expect(rules({ mode: 'analyst', question: { ...QUESTION, metric: 'anything' } })).toEqual([]);
  });

  it('checks grain, window, materiality and expected', () => {
    expect(rules(valid({ question: { ...QUESTION, grain: 'year' } }))).toEqual(['question-grain-invalid']);
    for (const window of ['8', Infinity, NaN, 2, 2.9, 10_001, 10_000.5]) {
      expect(rules(valid({ question: { ...QUESTION, window } })), String(window)).toEqual(['question-window-invalid']);
    }
    expect(rules(valid({ question: { ...QUESTION, window: 3.9 } }))).toEqual([]);
    // At day grain the window rounds up to whole weeks: 9,996 is tested as 9,996, 9,997 as 10,003.
    expect(rules(valid({ question: { ...QUESTION, grain: 'day', window: 9996 } }))).toEqual([]);
    expect(issue(valid({ question: { ...QUESTION, grain: 'day', window: 9997 } }), 'question-window-invalid')?.message).toContain('10,003');
    for (const materiality of [1, -0.1, '5%', NaN]) {
      expect(rules(valid({ question: { ...QUESTION, materiality } })), String(materiality)).toEqual(['question-materiality-invalid']);
    }
    expect(rules(valid({ question: { ...QUESTION, expected: 'positive' } }))).toEqual(['question-expected-invalid']);
  });

  it('checks the filter: pairs of text, one per column, on declared dimensions', () => {
    const q = (filter: unknown) => valid({ question: { ...QUESTION, filter } });
    expect(rules(q({ column: 'segment', value: 'SMB' }))).toEqual(['filter-invalid']);
    expect(rules(q(['segment']))).toEqual(['filter-invalid']);
    expect(issue(q([{ column: 'segment', value: 2026 }]), 'filter-invalid')?.message).toContain('write it as "2026"');
    expect(rules(q([{ column: 'segment', value: 'SMB' }, { column: 'segment', value: 'Enterprise' }]))).toEqual(['filter-column-repeated']);
    expect(rules(q([{ column: 'country', value: 'DE' }]))).toEqual(['filter-column-not-dimension']);
    expect(issue(q([{ column: 'segment' }]), 'filter-invalid')?.message).toContain('is missing: it must be text');
    expect(rules(q([{ column: 'segment', value: '' }]))).toEqual(['filter-value-never-matches']);
    expect(issue(q([{ column: 'segment', value: ' SMB' }]), 'filter-value-never-matches')?.fix).toContain('"SMB"');
    expect(rules(q([{ column: 'segment', value: '(missing)' }]))).toEqual([]);
  });
});

describe('preset questions', () => {
  const preset = (over: Record<string, unknown> = {}) => ({ id: 'weekly', label: 'Did weekly revenue move?', question: QUESTION, ...over });

  it('accepts presets in place of a question', () => {
    expect(rules({ roles: ROLES, questions: [preset(), preset({ id: 'monthly', question: { ...QUESTION, grain: 'month', window: 3 } })] })).toEqual([]);
  });

  it('checks each preset and its question', () => {
    // Not a list: no preset can be picked, so there is no question either.
    expect(rules({ roles: ROLES, questions: preset() })).toEqual(['questions-not-array', 'question-missing']);
    expect(rules({ roles: ROLES, questions: [null] })).toEqual(['preset-invalid']);
    expect(rules({ roles: ROLES, questions: [preset({ label: '' })] })).toEqual(['preset-label-blank']);
    // No label: fine alone with an id, a crash once the picker renders, refused without an id.
    expect(rules({ roles: ROLES, questions: [preset({ label: undefined })] })).toEqual(['preset-label-missing']);
    expect(rules({ roles: ROLES, questions: [preset({ label: undefined }), preset({ id: 'b' })] })).toEqual(['preset-invalid']);
    expect(rules({ roles: ROLES, questions: [preset({ id: undefined, label: undefined })] })).toEqual(['preset-invalid']);
    expect(rules({ roles: ROLES, questions: [preset({ id: 7 })] })).toEqual(['preset-invalid']);
    const i = issue({ roles: ROLES, questions: [preset({ question: { decision: 'x', metric: 'profit' } })] }, 'question-metric-invalid');
    expect(i?.path).toBe('questions[0].question.metric');
  });

  it('warns on presets known by the same id, or label when they have none', () => {
    expect(rules({ roles: ROLES, questions: [preset(), preset()] })).toEqual(['preset-id-duplicate']);
    expect(issue({ roles: ROLES, questions: [preset(), preset()] }, 'preset-id-duplicate')?.message).toContain('picks questions[0]');
    const differ = issue({ roles: ROLES, questions: [preset(), preset({ question: { ...QUESTION, grain: 'month' } })] }, 'preset-id-duplicate');
    expect(differ?.message).toContain('tells them apart by their questions');
    expect(rules({ roles: ROLES, questions: [preset({ id: undefined }), preset({ id: undefined })] })).toEqual(['preset-id-duplicate']);
    expect(rules({ roles: ROLES, questions: [preset(), preset({ id: 'other' })] })).toEqual([]);
  });

  it('warns that question wins over questions', () => {
    expect(rules(valid({ questions: [preset()] }))).toEqual(['question-overrides-questions']);
  });
});

describe('options and datasetOptions', () => {
  it('checks engine options and their ranges', () => {
    const o = (options: unknown) => rules(valid({ options }));
    expect(o('fast')).toEqual(['options-invalid']);
    expect(o({ now: '2026-01-31' })).toEqual(['options-invalid']);
    expect(o({ seed: 1.5 })).toEqual(['options-invalid']);
    expect(o({ seed: 2 ** 60 })).toEqual(['options-invalid']);
    expect(o({ now: 1_793_577_600_000.5 })).toEqual(['options-invalid']);
    expect(o({ now: 9e15 })).toEqual(['options-invalid']);
    expect(o({ now: -8.64e15, seed: -0 })).toEqual([]);
    expect(issue(valid({ options: { sead: 1 } }), 'unknown-field')?.fix).toContain('seed');
    expect(o({ resamples: 99 })).toEqual(['options-invalid']);
    expect(o({ resamples: 100_001 })).toEqual(['options-invalid']);
    expect(o({ resamples: 150.5 })).toEqual([]);
    expect(o({ alpha: 0 })).toEqual(['options-invalid']);
    expect(o({ alpha: 1 })).toEqual(['options-invalid']);
    expect(o({ scanAssociations: 'yes' })).toEqual(['options-invalid']);
  });

  it('checks dataset options that need no rows', () => {
    const d = (datasetOptions: unknown) => rules(valid({ datasetOptions }));
    expect(d('orders')).toEqual(['dataset-options-invalid']);
    expect(d({ types: ['number'] })).toEqual(['dataset-options-invalid']);
    expect(d({ types: { price: 'float' } })).toEqual(['dataset-options-invalid']);
    expect(d({ dateOrder: 'ymd' })).toEqual(['dataset-options-invalid']);
    // The engine reads only undefined as left out for dateOrder; null is refused. null is fine elsewhere.
    expect(d({ dateOrder: null })).toEqual(['dataset-options-invalid']);
    expect(d({ types: null, name: null, csv: null })).toEqual([]);
    expect(d({ name: 5 })).toEqual(['dataset-options-invalid']);
    expect(d({ name: 'x'.repeat(1001) })).toEqual(['name-too-long']);
    for (const delimiter of [';;', '"', '\n', '']) expect(d({ csv: { delimiter } }), JSON.stringify(delimiter)).toEqual(['dataset-options-invalid']);
    expect(d({ csv: ';' })).toEqual(['dataset-options-invalid']);
    // JSON can carry a "__proto__" field, which a saved project refuses.
    expect(d(JSON.parse('{"__proto__": {}}'))).toEqual(['field-not-allowed']);
    expect(d({ types: JSON.parse('{"__proto__": "number"}') })).toEqual(['field-not-allowed']);
    expect(d({ roles: ROLES })).toEqual(['dataset-options-roles']);
  });
});

describe('bounds', () => {
  it('keeps answers short however long the names or lists are', () => {
    const measures = Array.from({ length: 24_000 }, (_, i) => `m${i}${'x'.repeat(30)}`);
    const presets = Array.from({ length: 25 }, (_, i) => ({ id: `p${i}`, label: 'L', question: { decision: 'd', metric: 'z' } }));
    const answer = JSON.stringify(validateThesisConfig({ roles: { measures }, questions: presets }), null, 2);
    expect(answer.length).toBeLessThan(100_000);
    const key = 'k'.repeat(300_000);
    expect(JSON.stringify(validateThesisConfig(valid({ [key]: 1 }))).length).toBeLessThan(5_000);
  });

  it('computes no expensive suggestion for huge names', () => {
    const start = performance.now();
    validateThesisConfig({ roles: { measures: ['a'.repeat(60_000)] }, question: { decision: 'd', metric: 'b'.repeat(60_000) } });
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, label: 'L', question: { decision: 'd', metric: 'c'.repeat(2_000) } }));
    validateThesisConfig({ roles: { measures: ['a'.repeat(20_000)] }, questions: many });
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('lists at most the cap per rule however many presets or filter entries are bad', () => {
    const many = Array.from({ length: 2_000 }, () => null);
    for (const config of [
      { roles: ROLES, questions: many },
      valid({ question: { ...QUESTION, filter: many } }),
      { roles: ROLES, questions: Array.from({ length: 2_000 }, () => ({ label: 'x', question: QUESTION })) },
    ]) {
      const { issues } = validateThesisConfig(config);
      const perRule = new Map<string, number>();
      for (const i of issues) perRule.set(i.rule, (perRule.get(i.rule) ?? 0) + 1);
      for (const [rule, n] of perRule) expect(n, rule).toBeLessThanOrEqual(MAX_ISSUES_PER_RULE + 1);
      expect(JSON.stringify(issues).length).toBeLessThan(200_000);
    }
  });
});
