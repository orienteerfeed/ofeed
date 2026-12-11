import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { permissions } = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));

test('pnpm command runners do not auto-approve arbitrary commands', () => {
  const commands = permissions.allow
    .filter((rule) => rule.startsWith('Bash(pnpm '))
    .map((rule) => rule.slice(5, -1));
  const runners = commands.filter((command) =>
    /^pnpm (?:(?:run|exec|dlx|--filter|prisma)\b|db:)/.test(command),
  );
  for (const command of runners) {
    assert.ok(!command.includes('*'), `Expected an exact rule: ${command}`);
    assert.doesNotMatch(command, /\b(?:reset|deploy|seed)\b|db:migrate/);
  }
  assert.ok(commands.includes('pnpm --filter ./apps/server exec prisma generate'));
  assert.ok(commands.includes('pnpm --filter ./apps/server exec prisma migrate status'));
  assert.ok(commands.includes('pnpm --filter ./apps/client test'));
  assert.ok(permissions.ask.includes('Bash(pnpm prisma migrate reset:*)'));
});

test('sensitive files retain both read and edit protection', () => {
  for (const path of ['.env', '.env.local', '.env.*.local', '.env.production', '.env.development', '.env.test', '*.pem', '*.key']) {
    assert.ok(permissions.deny.includes(`Read(./**/${path})`));
    assert.ok(permissions.deny.includes(`Edit(./**/${path})`));
  }
});
