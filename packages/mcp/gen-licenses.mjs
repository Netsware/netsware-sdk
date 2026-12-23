// Writes THIRD_PARTY_LICENSES.md from the licence files of every package bundled into dist/index.js.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const bundle = readFileSync('dist/index.js', 'utf8');
const names = [...new Set([...bundle.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)].map((m) => m[1]))].sort();
let out = '# Third-party licences\n\nnetsware-mcp bundles these packages into `dist/index.js`.\n';
for (const name of names) {
  const dir = join('node_modules', name);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  out += `\n## ${name} ${pkg.version} (${pkg.license})\n`;
  for (const f of readdirSync(dir).filter((f) => /^(licen[cs]e|notice)/i.test(f)).sort()) {
    out += `\n${f}:\n\n\`\`\`text\n${readFileSync(join(dir, f), 'utf8').trim()}\n\`\`\`\n`;
  }
}
writeFileSync('THIRD_PARTY_LICENSES.md', out);
console.log(names.join(', '));
