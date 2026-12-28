import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { MCP_TOOLS } from '../tools/index.js';

const catalogPath = fileURLToPath(
  new URL('../../../../../../docs/api/mcp-tools.md', import.meta.url),
);

/** Rows of the catalog tables: `| \`name\` | risk | category | scopes | feature | weight | ...`. */
function catalogRows() {
  const rows = new Map<string, string[]>();
  for (const line of readFileSync(catalogPath, 'utf8').split('\n')) {
    const match = /^\| `([a-z_]+)` \|/.exec(line);
    if (!match) continue;
    const cells = line.split(' | ').map((cell) => cell.replace(/^\|\s*|\s*\|$/g, '').trim());
    rows.set(match[1]!, cells);
  }
  return rows;
}

describe('docs/api/mcp-tools.md', () => {
  const rows = catalogRows();

  it('documents exactly the registered tools', () => {
    expect([...rows.keys()].sort()).toEqual(MCP_TOOLS.map((tool) => tool.name).sort());
  });

  it.each(MCP_TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s: risk, category, scopes, feature and weight match',
    (name, tool) => {
      const [, risk, category, scopes, feature, weight] = rows.get(name)!;
      expect(risk).toBe(tool.risk);
      expect(category).toBe(tool.category);
      expect(scopes).toBe(tool.scopes.map((scope) => `\`${scope}\``).join(', '));
      expect(feature).toBe(tool.feature ?? '–');
      expect(Number(weight)).toBe(tool.weight);
    },
  );

  it('never registers R5 operations', () => {
    expect(MCP_TOOLS.some((tool) => (tool.risk as string) === 'R5')).toBe(false);
  });
});
