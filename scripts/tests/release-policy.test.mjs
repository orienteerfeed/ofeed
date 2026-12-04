import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCommits, fallbackLevel } from '../release/analyze-commits.mjs';
import { rollChangelog } from '../release/roll-changelog.mjs';

const changelog =
  '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- One bug.\n\n## [1.0.0] - 2025-01-01\n\n- History.\n';
const now = '2026-12-04';
const url = 'https://github.com/orienteerfeed/ofeed/releases/tag/v1.1.0';

async function analyze(message, label, override) {
  const snapshot = {
    OFEED_RELEASE_LABEL: process.env.OFEED_RELEASE_LABEL,
    OFEED_RELEASE_OVERRIDE: process.env.OFEED_RELEASE_OVERRIDE,
  };
  function set(key, value) {
    if (value) process.env[key] = value;
    else delete process.env[key];
  }
  set('OFEED_RELEASE_LABEL', label);
  set('OFEED_RELEASE_OVERRIDE', override);
  try {
    return await analyzeCommits(
      {},
      {
        commits: [{ message, hash: 'fixture' }],
        cwd: process.cwd(),
        logger: { log() {} },
      }
    );
  } finally {
    for (const [key, value] of Object.entries(snapshot)) set(key, value);
  }
}

test('Conventional Commit beats the fallback label', async () => {
  assert.equal(await analyze('fix(api): correct input', 'major'), 'patch');
  assert.equal(await analyze('feat(api): new input'), 'minor');
  assert.equal(await analyze('feat(api)!: use different input'), 'major');
  assert.equal(
    await analyze('fix(api): correct input\n\nBREAKING CHANGE: old input removed'),
    'major'
  );
});

test('labels and legacy trailers are fallback only', async () => {
  assert.equal(await analyze('chore: ship config', 'minor'), 'minor');
  assert.equal(await analyze('chore: ship config\n\nRelease-Type: patch', 'minor'), 'minor');
  assert.equal(await analyze('docs: clarify usage'), null);
  assert.equal(
    fallbackLevel([{ message: 'chore: sync [skip release]\n\nRelease-Type: major' }]),
    null
  );
});

test('manual dispatch can explicitly choose the release level', async () => {
  assert.equal(await analyze('feat(api): add input', 'minor', 'major'), 'major');
  await assert.rejects(() => analyze('fix: input', null, 'invalid'), /Invalid manual release type/);
});

test('rolls curated Unreleased entries without deleting existing history', () => {
  const updated = rollChangelog(changelog, '1.1.0', now, url);
  assert.match(
    updated,
    /## \[Unreleased\]\n\n## \[1\.1\.0\] - 2026-12-04\n\n### Fixed\n\n- One bug\./
  );
  assert.match(updated, /## \[1\.0\.0\] - 2025-01-01\n\n- History\./);
  assert.equal(rollChangelog(updated, '1.1.0', now, url), updated);
});

test('empty releases retain links and an RC never clears Unreleased', () => {
  const input = '# Changelog\n\n## [Unreleased]\n\n[Unreleased]: https://example.com/compare\n';
  const updated = rollChangelog(input, '1.1.0', now, url);
  assert.ok(updated.includes(url));
  assert.ok(updated.endsWith('[Unreleased]: https://example.com/compare\n'));
  assert.throws(() => rollChangelog(input, '1.1.0-rc.1', now, url), /stable version/);
});

test('tag rules protect both channels; retention only selects actual RC image tags', () => {
  const rules = JSON.parse(readFileSync('.github/rulesets/protect-release-tags.json', 'utf8'));
  assert.deepEqual(rules.conditions.ref_name, { include: ['refs/tags/v[0-9]*'], exclude: [] });
  assert.equal(rules.enforcement, 'active');
  assert.deepEqual(
    rules.rules.map(rule => rule.type),
    ['update', 'deletion']
  );
  assert.deepEqual(rules.bypass_actors, []);
  const cleanup = readFileSync('.github/workflows/cleanup-ghcr.yaml', 'utf8');
  const selector = new RegExp(cleanup.match(/delete-tags: '([^']+)'/)[1]);
  const exclude = new RegExp(cleanup.match(/pins='([^']+)'/)[1]);
  for (const tag of ['1.2.3', 'dev-0123456789', 'latest', '0.0.0-dev.1.1', 'v1.2.3-rc.1']) {
    assert.equal(selector.test(tag), false);
    assert.equal(exclude.test(tag), true);
  }
  assert.equal(selector.test('1.2.3-rc.1'), true);
  assert.equal(exclude.test('1.2.3-rc.1'), false);
  assert.equal(exclude.test('sha256:' + '0'.repeat(64)), false);
});
