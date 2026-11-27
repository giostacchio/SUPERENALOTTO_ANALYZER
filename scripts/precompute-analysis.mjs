import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const archive = JSON.parse(await readFile(path.join(root, 'data/estrazioni.json'), 'utf8'));
const source = await readFile(path.join(root, 'v62-single.js'), 'utf8');
const target = path.join(root, 'data', 'backtest.json');
const engineRevision = createHash('sha256').update(source).digest('hex').slice(0, 16);
try {
  const prior = JSON.parse(await readFile(target, 'utf8'));
  if (prior.engineRevision === engineRevision && prior.holdoutEnd === archive.latest.date) {
    console.log('Backtest già aggiornato: ' + prior.holdoutEnd);
    process.exit(0);
  }
} catch (error) {
  if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
}
const window = {};
vm.runInNewContext(source, { window, setTimeout, Date, Math, Set, Map, Array, Number, String });
const model = await window.SESingleV63.backtestSingle(archive.draws);
if (model.version !== 'V6.3' || model.holdoutEnd !== archive.latest.date) {
  throw new Error('L’analisi non coincide con l’archivio pubblicato');
}
model.engineRevision = engineRevision;
await writeFile(target, JSON.stringify(model) + '\n');
console.log(`Backtest aggiornato: ${model.any2plus}/${model.testN} con 2+; atteso ${model.expected2plus.toFixed(2)}`);
