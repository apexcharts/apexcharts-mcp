import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { READ_ONLY_TOOL } from '@apexcharts-mcp/core';

import { isKnownReference, readKnownFile, REFERENCE_INDEX } from './skill.js';
import { validateThesisConfig } from './validateConfig.js';

// No generate_config: an ApexThesis config is three short objects a host writes
// from its own columns (roles, question) and a placeholder would only invite
// guessed column names. No analysis tools either: those would need the rows,
// and ApexThesis never sends rows to a server (plan D5 rule 1).
export function registerThesisTools(server: McpServer): void {
  server.registerTool(
    'apexthesis_validate_config',
    {
      title: 'Validate ApexThesis config',
      annotations: { ...READ_ONLY_TOOL, title: 'Validate ApexThesis config' },
      description:
        'Check the properties set on an <apex-thesis> element, as one object such as ' +
        '`{ roles, question, questions, options, datasetOptions, mode }`, against what apex-thesis ' +
        'and its engine refuse or silently ignore: roles with no measure or a column in two roles, ' +
        'a question without a decision, a metric that is not a declared measure, a window or ' +
        'materiality out of range, a filter on an undeclared dimension, engine options out of range, ' +
        'preset questions that share an id, enumerated values that fall back to their default, and ' +
        'unknown or read-only properties. Shape only: NEVER include `data` (the rows); a config ' +
        'holding it is refused without reading it, and checks that need the rows are left to the component.',
      inputSchema: {
        config: z
          .record(z.string(), z.unknown())
          .describe('The <apex-thesis> properties to validate, keyed by property name. Leave out `data`.'),
      },
    },
    async ({ config }) => {
      const result = validateThesisConfig(config);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    'apexthesis_get_reference',
    {
      title: 'Get ApexThesis reference doc',
      annotations: { ...READ_ONLY_TOOL, title: 'Get ApexThesis reference doc' },
      description:
        'Read the ApexThesis (<apex-thesis>) documentation from the bundled apexthesis-skill ' +
        'knowledge base, which is the package\'s own README.md and REFERENCE.md split by topic, plus ' +
        'its custom elements manifest. Call with no arguments to list the files; call with `file` to ' +
        'fetch one. Use it for the roles / data / question properties, Analyst mode, the findings board, ' +
        'saving and loading, the engine worker per bundler, framework use, styling and troubleshooting.',
      inputSchema: {
        file: z
          .string()
          .optional()
          .describe('Filename to read (e.g. "SKILL.md", "usage.md"). Omit to list available files.'),
      },
    },
    async ({ file }) => {
      if (!file) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ count: REFERENCE_INDEX.length, files: REFERENCE_INDEX }, null, 2),
            },
          ],
        };
      }

      if (!isKnownReference(file)) {
        const known = REFERENCE_INDEX.map((e) => e.file).join(', ');
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown reference file "${file}". Available: ${known}.` }],
        };
      }

      const text = await readKnownFile(file);
      return { content: [{ type: 'text', text }] };
    },
  );
}
