import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const output = new URL('./build/', import.meta.url);
const renderer = new URL('render.mjs', output);
await mkdir(output, { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL('./render.mjs', import.meta.url))],
  outfile: fileURLToPath(renderer),
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
});
const { renderPages } = await import(renderer.href);
await Promise.all(Object.entries(renderPages()).map(([name, html]) => writeFile(new URL(`${name}.html`, output), html)));
