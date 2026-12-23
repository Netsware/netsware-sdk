// Builds dist/index.js: ONE file with the Netsware SDK (from ../sdk/src, the same repo and
// version) and the MCP library bundled in, so `npx netsware-mcp` installs nothing else.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const sdkVersion = JSON.parse(readFileSync(new URL('../sdk/package.json', import.meta.url))).version;
await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: false,
  legalComments: 'eof',
  alias: { 'netsware-sdk': '../sdk/src/index.ts' },
  banner: { js: `// netsware-mcp, bundled with netsware-sdk ${sdkVersion}. Licences: THIRD_PARTY_LICENSES.md\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);` },
  logLevel: 'warning',
});
console.log('built dist/index.js');
