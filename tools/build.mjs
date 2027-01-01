import { build } from 'esbuild';
import { mkdir, readFile, writeFile, copyFile, cp, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const out = 'docs',
  pdf = 'node_modules/pdfjs-dist';
await mkdir(out + '/vendor', { recursive: true });
await mkdir(out + '/art', { recursive: true });
await build({
  entryPoints: ['web/app.js'],
  bundle: true,
  minify: true,
  legalComments: 'none',
  format: 'esm',
  target: ['es2022', 'safari16.4'],
  loader: { '.md': 'text' },
  external: ['./vendor/pdf.mjs'],
  outfile: out + '/app.js',
});
await build({
  entryPoints: ['web/style.css'],
  bundle: true,
  minify: true,
  legalComments: 'none',
  target: ['safari16.4', 'chrome112', 'firefox114'],
  outfile: out + '/ui.css',
});
for (const name of ['thinker.webp', 'icon.svg', 'share.jpg']) {
  if ((await readdir('web/art')).includes(name)) await copyFile('web/art/' + name, out + '/art/' + name);
}
for (const name of ['pdf', 'pdf.worker'])
  await copyFile(pdf + '/legacy/build/' + name + '.min.mjs', out + '/vendor/' + name + '.mjs');
for (const dir of ['cmaps', 'standard_fonts'])
  await cp(pdf + '/' + dir, out + '/vendor/' + dir, { recursive: true });
const packages = ['@mozilla/readability', 'fflate', 'marked', 'lucide', 'pdfjs-dist'];
const notices = await Promise.all(
  packages.map(async (pkg) => {
    const path = 'node_modules/' + pkg + '/';
    const license = pkg === '@mozilla/readability' ? 'LICENSE.md' : 'LICENSE';
    const meta = JSON.parse(await readFile(path + 'package.json', 'utf8'));
    return pkg + ' ' + meta.version + '\n' + (await readFile(path + license, 'utf8')).trim() + '\n';
  })
);
await writeFile(out + '/NOTICES.txt', notices.join('\n\n'));
await writeFile(out + '/.nojekyll', '');
let html = await readFile('web/index.html', 'utf8');
for (const name of ['app.js', 'ui.css']) {
  const hash = createHash('sha256')
    .update(await readFile(out + '/' + name))
    .digest('hex')
    .slice(0, 12);
  html = html.replace('./' + name + '"', './' + name + '?v=' + hash + '"');
}
await writeFile(out + '/index.html', html);
console.log('Built static app in docs/.');
