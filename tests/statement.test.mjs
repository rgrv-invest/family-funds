// Download (Excel statement): data and workbook. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleStore } from '../js/data.js';
import { buildStatement } from '../js/statement.js';
import { statementXlsx } from '../js/statement-xlsx.js';
import { sheetNames } from '../js/xlsx-write.js';
import { readXlsx } from '../js/xlsx.js';
import { summarize, holdingsOfFolios } from '../js/calc.js';

const s = sampleStore.get();
const core = s.portfolios.find((p) => p.name === 'Core equity');

test('portfolio statement: its folios, schemes with transactions, shares; totals match the app', () => {
  const st = buildStatement(s, { portfolioId: core.id }, '2026-12-09');
  assert.equal(st.format, 'family-funds-statement');
  assert.equal(st.members.length, 1);
  const m = st.members[0];
  const folios = s.folios.filter((f) => f.portfolioId === core.id);
  assert.equal(m.mutualFunds.folios.length, folios.length);
  const app = summarize(holdingsOfFolios(s, folios.map((f) => f.id)), s);
  assert.equal(m.mutualFunds.totals.invested, Math.round(app.invested * 100) / 100);
  const txns = m.mutualFunds.folios.flatMap((f) => f.schemes.flatMap((x) => x.transactions));
  assert.equal(txns.length, holdingsOfFolios(s, folios.map((f) => f.id)).reduce((a, h) => a + h.txns.length, 0));
  const last = m.mutualFunds.folios[0].schemes[0].transactions.at(-1);
  assert.equal(last.balanceUnits, m.mutualFunds.folios[0].schemes[0].units); // running balance ends at the units held
  assert.ok(m.shares.accounts.length >= 1);
});

test('family statement: every member, plus Unassigned when something is', () => {
  const st = buildStatement(s, { family: true }, '2026-12-09');
  assert.deepEqual(st.members.map((m) => m.member), [...s.members.map((m) => m.name), 'Unassigned']);
});

test('workbook: two sheets per member, flat tables, read me; reads back as a valid .xlsx', async () => {
  const st = buildStatement(s, { family: true }, '2026-12-09');
  const sheets = await readXlsx(statementXlsx(st));
  assert.deepEqual(sheets.map((x) => x.name), [...st.members.flatMap((m) => [`${m.member} - Mutual funds`, `${m.member} - Shares`]),
    'Funds', 'Fund transactions', 'Shares', 'Share transactions', 'Dividends', 'Read me']);
  const ftx = sheets.find((x) => x.name === 'Fund transactions').rows;
  const n = st.members.reduce((a, m) => a + m.mutualFunds.folios.reduce((b, f) => b + f.schemes.reduce((c, x) => c + x.transactions.length, 0), 0), 0);
  assert.equal(ftx.length - 1, n); // header + one row per transaction
  const cas = sheets[0].rows.map((r) => r[0]);
  assert.ok(cas.includes('FOLIO') && cas.includes('SUMMARY') && cas.includes('TXN') && cas.includes('TOTAL'));
});

test('sheet names: Excel limits (31 characters, no []:*?/\\, unique)', () => {
  assert.deepEqual(sheetNames(['A very long member name indeed - Mutual funds', 'A very long member name indeed - Mutual funds', 'x/y']),
    ['A very long member name indeed', 'A very long member name indee 2', 'x-y']);
});
