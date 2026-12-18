import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function rollChangelog(source, version, date, fallback) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Expected a stable version and ISO release date');
  }
  if (source.split('\n').some(line => line.startsWith(`## [${version}]`))) return source;
  const unreleased = /^## \[Unreleased\][ \t]*$/m.exec(source);
  if (!unreleased) throw new Error('CHANGELOG.md is missing its Unreleased section');
  const start = unreleased.index + unreleased[0].length;
  const boundary = /^## |^\[[^\]]+\]:/m.exec(source.slice(start));
  const end = boundary ? start + boundary.index : source.length;
  const curated = source.slice(start, end).trim();
  const fallbackEntry = `### Changed\n\n- See the [GitHub release notes](${fallback}).`;
  return `${source.slice(0, start)}\n\n## [${version}] - ${date}\n\n${curated || fallbackEntry}\n${boundary ? `\n${source.slice(end)}` : ''}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , version, date, url] = process.argv;
  const file = 'CHANGELOG.md';
  writeFileSync(file, rollChangelog(readFileSync(file, 'utf8'), version, date, url));
}
