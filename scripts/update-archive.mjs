import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESTINATION = path.join(ROOT, 'data', 'estrazioni.json');
const SOURCE = 'https://superenalottooggi.com/dati/superenalotto.csv';

function validDraw(row) {
  if (!Array.isArray(row) || row.length < 8) return null;
  const [, date, ...rest] = row;
  const contest = Number(row[0]);
  const nums = rest.slice(0, 6).map(Number).sort((a, b) => a - b);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date ||
      date > new Date().toISOString().slice(0, 10) ||
      !Number.isInteger(contest) || contest < 1 || contest > 400 ||
      nums.some(n => !Number.isInteger(n) || n < 1 || n > 90) ||
      new Set(nums).size !== 6) return null;
  return { year: Number(date.slice(0, 4)), contest, date, nums };
}

export function parseArchive(csv) {
  const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const expected = 'concorso,data,n1,n2,n3,n4,n5,n6';
  if (!lines[0]?.startsWith(expected)) throw new Error('Intestazione archivio non riconosciuta');
  const byDate = new Map();
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const parsed = validDraw(line.split(','));
    if (!parsed) throw new Error('Riga non valida: ' + line.slice(0, 110));
    if (byDate.has(parsed.date)) throw new Error('Data duplicata: ' + parsed.date);
    byDate.set(parsed.date, parsed);
  }
  const draws = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (draws.length < 4000 || draws[0].date !== '1997-12-03') {
    throw new Error('Archivio troppo corto o prima estrazione incoerente');
  }
  for (let i = 1; i < draws.length; i++) {
    const current = draws[i];
    const previous = draws[i - 1];
    if (current.year === previous.year && current.contest <= previous.contest) {
      throw new Error('Numerazione dei concorsi incoerente: ' + current.date);
    }
  }
  return draws;
}

async function readExisting() {
  try { return JSON.parse(await readFile(DESTINATION, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function updateArchive() {
  const response = await fetch(SOURCE, {
    headers: { 'User-Agent': 'SuperEnalotto-Analyzer-Archive-Updater/1.0' },
    signal: AbortSignal.timeout(25000),
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`Download CSV: HTTP ${response.status}`);
  const draws = parseArchive(await response.text());
  const previous = await readExisting();
  const latest = draws.at(-1);
  if (previous?.latest?.date && latest.date < previous.latest.date) {
    throw new Error('La fonte è meno aggiornata dell’archivio già pubblicato');
  }
  if (previous?.draws?.length) {
    const oldByDate = new Map(previous.draws.map(d => [d.date, d]));
    for (const draw of draws) {
      const old = oldByDate.get(draw.date);
      if (old && (old.contest !== draw.contest || old.nums.join(',') !== draw.nums.join(','))) {
        throw new Error('Estrazione storica modificata dalla fonte: ' + draw.date);
      }
    }
  }
  const payload = {
    schemaVersion: 1,
    source: SOURCE,
    generatedAt: new Date().toISOString(),
    count: draws.length,
    latest,
    draws
  };
  // Non creare commit inutili quando l'estrazione più recente non è cambiata.
  if (previous?.latest?.date === latest.date && previous?.count === draws.length) {
    process.stdout.write(`Nessuna nuova estrazione: ${latest.date} (${draws.length} concorsi)\n`);
    return { changed: false, latest };
  }
  await mkdir(path.dirname(DESTINATION), { recursive: true });
  await writeFile(DESTINATION, JSON.stringify(payload) + '\n', 'utf8');
  process.stdout.write(`Archivio pubblicabile: ${draws.length} concorsi, ultimo ${latest.contest}/${latest.year} del ${latest.date}\n`);
  return { changed: true, latest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  updateArchive().catch(error => { console.error(error.message); process.exitCode = 1; });
}
