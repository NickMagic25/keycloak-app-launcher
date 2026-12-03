import { build, transform } from 'esbuild';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
const license = await readFile(path.join(root, 'LICENSE-keycloak-js.txt'), 'utf8');
const yamlLicense = await readFile(path.join(root, 'node_modules/yaml/LICENSE'), 'utf8');
const javascript = await build({
  absWorkingDir: root, entryPoints: ['src/main.js'], bundle: true, minify: true,
  format: 'esm', platform: 'browser', target: ['es2022'], write: false,
  charset: 'utf8', legalComments: 'inline', logLevel: 'silent',
  banner: { js: `/*! Bundled keycloak-js 26.2.5 — Apache-2.0.\nCopyright 2016 Red Hat, Inc. and/or its affiliates and other contributors.\nBundled and minified for Keycloak App Launcher.\n${license.replaceAll('*/', '* /')}\nBundled yaml 2.9.1 — ISC.\n${yamlLicense.replaceAll('*/', '* /')}\n*/` },
});
const css = await transform(await readFile(path.join(root, 'src/app.css'), 'utf8'),
  { loader: 'css', minify: true, charset: 'utf8', target: ['es2022'] });
const assets = new Map([
  ['app.js', javascript.outputFiles[0].contents],
  ['app.css', Buffer.from(css.code)],
  ['index.html', await readFile(path.join(root, 'src/index.html'))],
]);
const directory = path.join(root, 'dist');
if (!check) await mkdir(directory, { recursive: true });
if (check) {
  const names = await readdir(directory);
  if (names.sort().join(',') !== [...assets.keys()].sort().join(',')) throw new Error('Unexpected dist files');
}
for (const [name, expected] of assets) {
  const filename = path.join(directory, name);
  if (check) {
    const actual = await readFile(filename);
    if (!actual.equals(Buffer.from(expected))) throw new Error(`Generated ${name} is stale; run npm run build`);
  } else {
    await writeFile(filename, expected);
  }
}
console.log(check ? 'Static bundle is reproducible and current (3 files).' : 'Built dist/index.html, dist/app.js, dist/app.css.');
