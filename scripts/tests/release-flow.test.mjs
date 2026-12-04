import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import semanticRelease from 'semantic-release';

test('release engine numbers RCs and promotes to the stable version without an RC suffix', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'ofeed-release-check-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const remote = join(temp, 'remote.git');
  const work = join(temp, 'work');
  const git = (...args) =>
    execFileSync('git', ['-C', work, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  mkdirSync(work);
  git('init', '--bare', '-b', 'main', remote);
  git('init', '-b', 'main');
  git('config', 'user.name', 'OFEED Test');
  git('config', 'user.email', 'fixture@example.invalid');
  git('remote', 'add', 'origin', remote);
  const commit = message => git('commit', '--allow-empty', '-m', message);
  commit('chore: base');
  git('tag', 'v1.10.0');
  git('push', '-u', 'origin', 'main', '--tags');
  git('checkout', '-b', 'develop');
  commit('feat(api): new contract');
  git('push', '-u', 'origin', 'develop');

  const settings = JSON.parse(readFileSync('.releaserc.json', 'utf8'));
  const options = {
    ci: false,
    repositoryUrl: remote,
    branches: settings.branches,
    tagFormat: settings.tagFormat,
    plugins: [resolve(settings.plugins[0])],
  };
  const quiet = new Writable({ write: (_, __, next) => next() });
  const release = () =>
    semanticRelease(options, {
      cwd: work,
      env: { PATH: process.env.PATH, HOME: temp },
      stdout: quiet,
      stderr: quiet,
    });

  assert.equal((await release()).nextRelease.gitTag, 'v1.11.0-rc.1');
  commit('fix(api): revise new contract');
  git('push', 'origin', 'develop');
  assert.equal((await release()).nextRelease.gitTag, 'v1.11.0-rc.2');
  git('checkout', 'main');
  git('merge', '--no-ff', 'develop', '-m', 'Merge develop');
  git('push', 'origin', 'main');
  assert.equal((await release()).nextRelease.gitTag, 'v1.11.0');
  commit('chore(release): sync v1.11.0 metadata [skip release]');
  git('push', 'origin', 'main');
  assert.equal(await release(), false);
});
