#!/usr/bin/env node
// PreToolUse(Edit|Write|MultiEdit|NotebookEdit): block hand-edits of generated artifacts
// (see AGENTS.md). Exit 2 blocks the call and feeds stderr back to Claude.
// Cross-platform: no shell dependencies, handles Windows and POSIX paths.
import path from 'node:path';

const GENERATED = [
  { test: (rel) => rel === 'apps/client/src/routeTree.gen.ts', fix: 'pnpm --filter ./apps/client dev (TanStack Router regenerates it)' },
  { test: (rel) => rel.startsWith('apps/server/src/generated/'), fix: 'pnpm db:generate (Prisma) / the relevant generator' },
];

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const input = JSON.parse(await readStdin());
  const target = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path;
  if (typeof target !== 'string' || target === '') return 0;

  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd());
  const rel = path.relative(root, path.resolve(root, target)).split(path.sep).join('/');
  if (rel.startsWith('..')) return 0;

  const hit = GENERATED.find((g) => g.test(rel));
  if (hit) {
    console.error(
      `Blocked: ${rel} is a generated artifact and must not be edited by hand. Regenerate via ${hit.fix}.`,
    );
    return 2;
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`block-generated-files hook failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
