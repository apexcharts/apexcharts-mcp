import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { ProductMetadata } from '@apexcharts-mcp/core';

import { registerThesisTools } from './register.js';

export const id = 'thesis' as const;

export const metadata: ProductMetadata = {
  name: 'ApexThesis',
  useFor:
    'Testing what tabular data supports before charting it: the <apex-thesis> web component answers a stated decision with a verdict, the change and its interval, and the findings that survived its checks. Not a chart library: for charts use ApexCharts.',
  tools: ['apexthesis_validate_config', 'apexthesis_get_reference'],
  docs: 'https://apexcharts.com/apexthesis/docs/install/',
};

export function registerTools(server: McpServer): void {
  registerThesisTools(server);
}

export { readCompatibility } from './skill.js';
