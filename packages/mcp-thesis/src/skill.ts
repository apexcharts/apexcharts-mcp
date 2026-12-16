/**
 * Resolver for the ApexThesis skill knowledge base.
 *
 * apexthesis-skill is generated from the README.md, REFERENCE.md and
 * custom-elements.json that ship in apex-thesis, split by topic, so these
 * descriptions name the REFERENCE.md sections each file holds.
 */
import {
  createReferenceReader,
  readSkillCompatibility,
  type ReferenceEntry,
  type SkillCompatibility,
} from '@apexcharts-mcp/core';
import * as skill from 'apexthesis-skill';

export const REFERENCE_INDEX: ReferenceEntry[] = [
  {
    file: 'SKILL.md',
    description:
      'Top-level ApexThesis skill: the apex-thesis README (install, quick start, the roles / data / question properties, entry points, licence, performance, known limits) and a table of which reference file holds each REFERENCE.md section. Read this first.',
  },
  {
    file: 'usage.md',
    description:
      'REFERENCE.md "Use", "Analyst mode", "Charts", "Findings board": setting the inputs (compared by value), preset questions, records vs period totals, the six Analyst steps, the charts and ApexCharts as an optional peer, pinning findings to the board.',
  },
  {
    file: 'projects-and-exports.md',
    description:
      'REFERENCE.md "Saving and loading", "Markdown and print": save() and load() (a project is a recipe and holds no rows; load() never rejects and resolves null for a refused project), the events to save on, exportMarkdown() and printReport().',
  },
  {
    file: 'engine-and-data.md',
    description:
      'REFERENCE.md "Where the engine runs", "How many rows", "Security and data handling": the Web Worker per bundler (Vite, webpack, Next, esbuild, Rollup), main-thread fallback, row limits and timings, Content Security Policy, and what happens to the rows.',
  },
  {
    file: 'api.md',
    description:
      'REFERENCE.md "Properties", "Methods", "Events", "Styling", "Language", "Entry points and exports": every property, method and event in prose, the --at-* tokens and parts, localeText overrides, and every export.',
  },
  {
    file: 'frameworks.md',
    description:
      'REFERENCE.md "Without a wrapper", "Next.js and server rendering": React 19 and 18, Vue, Angular and Next.js with the custom element directly (there are no wrapper packages).',
  },
  {
    file: 'troubleshooting-and-limits.md',
    description:
      'REFERENCE.md "Troubleshooting", "Browsers", "Known limits": what each console message means and its fix, supported browsers, and every known limit with what to do about it.',
  },
  {
    file: 'licence.md',
    description:
      'REFERENCE.md "Licence": ApexThesis.setLicense(), Premium with no free tier, evaluation mode, and when an OEM licence is needed.',
  },
  {
    file: 'element-manifest.md',
    description:
      'Every public property (types, attributes, defaults, read-only ones marked), method signature, event, CSS custom property and part of <apex-thesis>, generated from its custom-elements.json.',
  },
];

const reader = createReferenceReader(REFERENCE_INDEX, skill);

export function isKnownReference(file: string): boolean {
  return reader.isKnown(file);
}

export async function readKnownFile(file: string): Promise<string> {
  return reader.read(file);
}

export function readCompatibility(): Promise<SkillCompatibility> {
  return readSkillCompatibility(skill);
}
