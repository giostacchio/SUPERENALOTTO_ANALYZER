import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const archive = JSON.parse(await readFile(path.join(root, 'data/estrazioni.json'), 'utf8'));
const source = await readFile(path.join(root, 'v63-single.js'), 'utf8');
const window = {};
vm.runInNewContext(source, { window, setTimeout, Date, Math, Set, Map, Array, Number, String });

assert.equal(archive.schemaVersion, 1);
assert.equal(archive.draws.length, archive.count);
assert.equal(archive.draws[0].date, '1997-12-03');
const engine = window.SESingleV63;
assert.ok(engine);

const first = engine.createRecord(archive.draws);
const second = engine.createRecord(archive.draws);
assert.equal(first.ticket.join(','), second.ticket.join(','), 'La giocata deve essere riproducibile');
assert.equal(first.ticket.length, 6);
assert.equal(new Set(first.ticket).size, 6);
assert.equal(first.pool.length, 18);
assert.equal(first.tickets.length, 1);
assert.equal(first.portfolioSize, 1);
assert.equal(first.afterDrawDate, archive.latest.date);

const stats = await engine.backtestSingle(archive.draws);
assert.equal(stats.version, 'V6.3');
assert.equal(stats.testN, 160);
assert.equal(stats.holdoutEnd, archive.latest.date);
assert.equal(stats.matches.reduce((a, b) => a + b, 0), stats.testN);
assert.ok(stats.probability2Plus > 0.04 && stats.probability2Plus < 0.06);
console.log('SMOKE PASS: ' + archive.count + ' estrazioni, sestina ' + first.ticket.join(' · '));
console.log('Backtest a 1 sestina: 2+ in ' + stats.any2plus + '/160, atteso ' + stats.expected2plus.toFixed(2) +
  '; media centri ' + stats.meanHits.toFixed(3) + ' vs atteso ' + stats.expectedMeanHits);
