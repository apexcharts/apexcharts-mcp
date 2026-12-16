import { describe, expect, it } from 'vitest';

// @ts-expect-error: a plain .mjs script with no declarations
import { parseCompanions, readMetadataField } from '../scripts/_skill-meta.mjs';

const SKILL_MD = `---
name: apexcharts
metadata:
  version: "4.3.0"
  library_version: "8.8.1"
  companions: "apex-analyst@0.6.0"
  npm: apexcharts
---
# body
`;

describe('parseCompanions', () => {
  it('returns nothing when the field is absent', () => {
    expect(parseCompanions(null)).toEqual([]);
    expect(parseCompanions('')).toEqual([]);
  });

  it('splits a comma-separated list and keeps a scoped name whole', () => {
    expect(parseCompanions('apex-analyst@0.6.0, @apex/commons@0.11.0')).toEqual([
      { npm: 'apex-analyst', version: '0.6.0' },
      { npm: '@apex/commons', version: '0.11.0' },
    ]);
  });

  it('reports a missing version as null rather than guessing', () => {
    expect(parseCompanions('apex-analyst')).toEqual([{ npm: 'apex-analyst', version: null }]);
    expect(parseCompanions('@apex/commons')).toEqual([{ npm: '@apex/commons', version: null }]);
  });

  it('reads from frontmatter without shadowing the main npm field', () => {
    expect(parseCompanions(readMetadataField(SKILL_MD, 'companions'))).toEqual([
      { npm: 'apex-analyst', version: '0.6.0' },
    ]);
    expect(readMetadataField(SKILL_MD, 'npm')).toBe('apexcharts');
    expect(readMetadataField(SKILL_MD, 'library_version')).toBe('8.8.1');
  });
});
