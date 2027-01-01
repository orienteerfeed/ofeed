#!/usr/bin/env node
// Adds or updates translation entries in every supported locale at once.
//
// Usage (from apps/client):
//   node scripts/i18n-add.mjs <entries.json> [namespace]
//
// <entries.json> maps a dotted path to one value per locale:
//   { "Pages.About.Title": { "en": "About", "cs": "O nás", "de": "…",
//                            "fr": "…", "es": "…", "ro": "…", "sv": "…" } }
// Every locale must be present; the script fails before writing otherwise.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCALES = ['en', 'cs', 'de', 'fr', 'es', 'ro', 'sv'];
const root = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'i18n',
  'locales'
);

const [file, namespace = 'translation'] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node scripts/i18n-add.mjs <entries.json> [namespace]');
  process.exit(1);
}

const entries = JSON.parse(readFileSync(file, 'utf8'));
for (const [path, values] of Object.entries(entries)) {
  const missing = LOCALES.filter(lng => typeof values[lng] !== 'string');
  if (missing.length) {
    console.error(`${path}: missing ${missing.join(', ')}`);
    process.exit(1);
  }
}

for (const lng of LOCALES) {
  const target = join(root, lng, `${namespace}.json`);
  const data = JSON.parse(readFileSync(target, 'utf8'));
  for (const [path, values] of Object.entries(entries)) {
    const parts = path.split('.');
    let node = data;
    for (const part of parts.slice(0, -1)) {
      if (typeof node[part] !== 'object' || node[part] === null)
        node[part] = {};
      node = node[part];
    }
    node[parts.at(-1)] = values[lng];
  }
  writeFileSync(target, `${JSON.stringify(data, null, 2)}\n`);
}
console.log(
  `Updated ${Object.keys(entries).length} entries in ${LOCALES.length} locales.`
);
