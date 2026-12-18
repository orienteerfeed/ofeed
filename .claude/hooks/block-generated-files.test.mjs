import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const hook = fileURLToPath(new URL('./block-generated-files.mjs', import.meta.url));
const root = path.resolve('project-fixture');
const worktree = path.join(root, '.claude', 'worktrees', 'feature');
const generated = 'apps/client/src/routeTree.gen.ts';
const prisma = 'apps/server/src/generated/prisma/index.ts';

function invoke(target, cwd = root) {
  const result = spawnSync(process.execPath, [hook], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify({ cwd, tool_input: { file_path: target } }),
  });
  assert.ifError(result.error);
  return result;
}

test('blocks generated files in the main checkout', () => {
  assert.equal(invoke(generated).status, 2);
  assert.equal(invoke(path.join(root, prisma)).status, 2);
});

test('blocks generated files in a Claude worktree for absolute and relative input', () => {
  const result = invoke(path.join(worktree, generated));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /routeTree\.gen\.ts is a generated artifact/);
  assert.equal(invoke(prisma, worktree).status, 2);
  assert.equal(invoke('src/routeTree.gen.ts', path.join(worktree, 'apps/client')).status, 2);
});

test('permits ordinary edits and similarly named non-generated paths', () => {
  assert.equal(invoke('apps/client/src/routes/index.tsx', worktree).status, 0);
  assert.equal(invoke(path.join(worktree, 'apps/server/src/generated-notes/index.ts')).status, 0);
});
