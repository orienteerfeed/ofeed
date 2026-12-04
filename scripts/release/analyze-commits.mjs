import { analyzeCommits as analyzeConventionalCommits } from '@semantic-release/commit-analyzer';

const levels = ['patch', 'minor', 'major'];
const levelPriority = level => levels.indexOf(level);

export function fallbackLevel(commits, label) {
  const hints = [label];
  const marker = /\[(?:release|version):\s*(patch|minor|major)\]/gi;
  const trailer = /^Release-Type:[ \t]*(patch|minor|major)[ \t]*$/gim;
  for (const { message } of commits) {
    if (/\[(?:skip release|release skip)\]/i.test(message)) continue;
    for (const pattern of [marker, trailer]) {
      for (const match of message.matchAll(pattern)) hints.push(match[1].toLowerCase());
    }
  }
  return hints.reduce(
    (best, level) => (levelPriority(level) > levelPriority(best) ? level : best),
    null
  );
}

export async function analyzeCommits(_, context) {
  const { OFEED_RELEASE_OVERRIDE: override, OFEED_RELEASE_LABEL: label } = process.env;
  if (override) {
    if (!levels.includes(override)) throw new Error(`Invalid manual release type: ${override}`);
    return override;
  }
  return (
    (await analyzeConventionalCommits({ preset: 'conventionalcommits' }, context)) ??
    fallbackLevel(context.commits, label)
  );
}
