import { mkdir, copyFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'public/ocr/v6');
await mkdir(dest, { recursive: true });
await copyFile(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'), path.join(dest, 'worker.min.js'));
await copyFile(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt'), path.join(dest, 'worker.LICENSE.txt'));
for (const file of await readdir(path.join(root, 'node_modules/tesseract.js-core'))) {
  if (/^tesseract-core-(simd-)?lstm\.(wasm\.js|wasm)$/.test(file) || file === 'LICENSE') {
    await copyFile(path.join(root, 'node_modules/tesseract.js-core', file), path.join(dest, file));
  }
}
for (const lang of ['chi_sim', 'eng']) {
  await copyFile(path.join(root, `node_modules/@tesseract.js-data/${lang}/4.0.0/${lang}.traineddata.gz`), path.join(dest, `${lang}.traineddata.gz`));
}
console.log('Self-hosted browser OCR assets prepared.');
