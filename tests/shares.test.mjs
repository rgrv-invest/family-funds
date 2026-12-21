// Share calculations. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareStats, summarizeShares, summarizeAll, summarize, xirr } from '../js/calc.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const yrs = (a, b) => (Date.parse(b) - Date.parse(a)) / (365 * 864e5);
const D = '2026-11-09'; // price date

test('opening lot (manual average price): qty, invested, gain, XIRR', () => {
  const st = shareStats({ txns: [{ date: '2023-11-09', qty: 60, price: 100, kind: 'opening' }] }, 150, D);
  assert.equal(st.qty, 60);
  assert.equal(st.invested, 6000);
  assert.equal(st.current, 9000);
  assert.equal(st.gain, 3000);
  close(st.gainPct, 0.5);
  close(st.xirr, Math.pow(9000 / 6000, 1 / yrs('2023-11-09', D)) - 1);
});

test('a sale reduces quantity at average cost', () => {
  const st = shareStats({ txns: [
    { date: '2023-01-01', qty: 10, price: 100, kind: 'buy' },
    { date: '2024-01-01', qty: 10, price: 200, kind: 'buy' },
    { date: '2025-01-01', qty: -5, price: 250, kind: 'sell' },
  ] }, 300, D);
  assert.equal(st.qty, 15);
  close(st.invested, 2250); // 15 × average 150
  close(st.avgPrice, 150);
  assert.equal(st.lastSale, '2025-01-01');
});

test('bonus / split adds quantity at zero cost', () => {
  const st = shareStats({ txns: [
    { date: '2023-01-01', qty: 50, price: 200, kind: 'opening' },
    { date: '2024-06-01', qty: 50, price: 0, kind: 'bonus' },
  ] }, 120, D);
  assert.equal(st.qty, 100);
  assert.equal(st.invested, 10000);
  close(st.avgPrice, 100);
  close(st.xirr, Math.pow(12000 / 10000, 1 / yrs('2023-01-01', D)) - 1); // the bonus lot adds no cash flow
});

test('missing buy price: current value only', () => {
  const sh = { isin: 'X', txns: [{ date: null, qty: 40, price: null, kind: 'opening' }] };
  const st = shareStats(sh, 50, D);
  assert.equal(st.current, 2000);
  assert.equal(st.invested, null);
  assert.equal(st.gain, null);
  assert.equal(st.xirrNote, 'nocost');
  const priced = { isin: 'Y', txns: [{ date: '2020-01-01', qty: 10, price: 100, kind: 'opening' }] };
  const sum = summarizeShares([sh, priced], { prices: { date: D, p: { X: [50], Y: [150] } }, navDate: D });
  assert.equal(sum.current, 3500);
  assert.equal(sum.invested, 1000);
  assert.equal(sum.gain, 500);
  assert.equal(sum.missingCost, 1);
});

test('price but no purchase date: XIRR shows nothing', () => {
  const st = shareStats({ txns: [{ date: null, qty: 10, price: 100, kind: 'opening' }] }, 150, D);
  assert.equal(st.invested, 1000);
  assert.equal(st.xirr, null);
  assert.equal(st.xirrNote, 'nodate');
});

test('held under a year: "< 1 yr" instead of an annualised figure', () => {
  const st = shareStats({ txns: [{ date: '2026-10-26', qty: 10, price: 100, kind: 'buy' }] }, 107, D);
  assert.equal(st.xirr, null);
  assert.equal(st.xirrNote, 'young');
  assert.equal(st.gain, 70);
});

test('dividends count in XIRR (not in gain)', () => {
  const base = { txns: [{ date: '2022-11-09', qty: 100, price: 100, kind: 'opening' }] };
  const without = shareStats(base, 120, D);
  const withDiv = shareStats({ ...base, dividends: [{ date: '2023-08-01', amount: 500 }, { date: '2024-08-01', amount: 500 }] }, 120, D);
  assert.equal(withDiv.gain, without.gain);
  assert.ok(withDiv.xirr > without.xirr);
  assert.equal(withDiv.hasDividends, true);
  close(withDiv.xirr, xirr([{ date: '2022-11-09', amount: -10000 }, { date: '2023-08-01', amount: 500 }, { date: '2024-08-01', amount: 500 }, { date: D, amount: 12000 }]));
});

test('fully sold shares count nowhere', () => {
  const sold = { isin: 'X', txns: [{ date: '2022-01-01', qty: 10, price: 100, kind: 'buy' }, { date: '2024-01-01', qty: -10, price: null, kind: 'sell' }] };
  const st = shareStats(sold, 200, D);
  assert.equal(st.held, false);
  assert.equal(st.qty, 0);
  const sum = summarizeShares([sold], { prices: { date: D, p: { X: [200] } }, navDate: D });
  assert.equal(sum.current, 0);
  assert.equal(sum.count, 0);
});

test('no price: excluded and counted as missing a price', () => {
  const sum = summarizeShares([{ isin: 'Z', txns: [{ date: '2020-01-01', qty: 5, price: 10, kind: 'buy' }] }], { prices: { date: D, p: {} }, navDate: D });
  assert.equal(sum.current, 0);
  assert.equal(sum.noPrice, 1);
});

test('All view: totals add up, XIRR merges funds and shares, Shares slice', () => {
  const state = {
    navDate: '2026-11-06', // fund NAV date earlier than the price date
    schemes: [{ code: 'f', nav: 30, assetClass: 'Equity', category: 'Flexi Cap' }],
    prices: { date: D, p: { S1: [200] } },
  };
  const holdings = [{ schemeCode: 'f', txns: [{ date: '2021-01-01', amount: 10000, units: 500 }] }];
  const shares = [{ isin: 'S1', txns: [{ date: '2022-01-01', qty: 50, price: 100, kind: 'opening' }] }];
  const all = summarizeAll(holdings, shares, state);
  const f = summarize(holdings, state);
  assert.equal(all.invested, 10000 + 5000);
  assert.equal(all.current, 15000 + 10000);
  assert.equal(all.gain, 5000 + 5000);
  close(all.xirr, xirr([{ date: '2021-01-01', amount: -10000 }, { date: '2022-01-01', amount: -5000 }, { date: D, amount: 25000 }]));
  assert.deepEqual(all.byAsset.map((a) => a.name).sort(), ['Equity', 'Shares']);
  close(all.byAsset.find((a) => a.name === 'Shares').pct, 10000 / 25000);
  close(all.byCategory[0].pct, 1); // categories stay a share of fund value
  // With no shares, the All view is exactly the funds view.
  const noShares = summarizeAll(holdings, [], state);
  assert.equal(noShares.xirr, f.xirr);
  assert.equal(noShares.invested, f.invested);
});

test('share names: NSE current name, then the broker name (ETFs), then the price file; ETFs get an ETF sector', async () => {
  const { shareInfo } = await import('../js/calc.js');
  const state = { prices: { p: { INE758E01017: [227.5, 'JIOFIN', 'JIO FIN SERVICES LTD'], INF109KB15Y7: [115.77, 'ICICIB22', 'ICICIPRAMC - BHARATIWIN'] } },
    stockMeta: { m: { INE758E01017: ['L', 'Financial Services', 'Jio Financial Services Ltd'] } } };
  assert.deepEqual(shareInfo(state, { isin: 'INE758E01017', name: 'Reliance Strategic Investments' }), { name: 'Jio Financial Services Ltd', symbol: 'JIOFIN', cap: 'Large', sector: 'Financial Services' });
  assert.deepEqual(shareInfo(state, { isin: 'INF109KB15Y7', name: 'Bharat 22 ETF' }), { name: 'Bharat 22 ETF', symbol: 'ICICIB22', cap: 'Unclassified', sector: 'ETF' });
  assert.equal(shareInfo(state, { isin: 'INF109KB15Y7' }).name, 'ICICIPRAMC - BHARATIWIN');
  assert.equal(shareInfo(state, { isin: 'INF109KB15Y7', sectorOverride: 'Diversified' }).sector, 'Diversified');
});

test("day's change: units held through the day × the move; bought today counts nothing; totals add up", async () => {
  const { holdingStats, summarize, prevPriceOf } = await import('../js/calc.js');
  const scheme = { code: 'f1', nav: 102, navDate: '2026-11-17', prevNav: 100, prevNavDate: '2026-11-16' };
  const h = { schemeCode: 'f1', folioId: 'x', txns: [
    { date: '2026-01-10', units: 50, amount: 4000 },
    { date: '2026-11-17', units: 10, amount: 1020 }] }; // bought on the latest NAV day
  const st = holdingStats(h, scheme, '2026-11-17');
  assert.equal(st.dayChange, 50 * 2);
  assert.equal(st.dayPrev, 50 * 100);
  assert.equal(holdingStats(h, { ...scheme, prevNav: undefined }, '2026-11-17').dayChange, null);

  const state = {
    navDate: '2026-11-17', schemes: [scheme], holdings: [h],
    prices: { date: '2026-11-17', p: { INE002A01018: [1367, 'RELIANCE', 'RELIANCE', 1344.8], INE009A01021: [1130, 'INFY', 'INFOSYS', 1145.1], INE040A01034: [815, 'HDFCBANK', 'HDFC BANK'] } },
  };
  assert.equal(prevPriceOf(state, 'INE040A01034'), null); // older price file: no previous close
  const shares = [
    { isin: 'INE002A01018', txns: [{ date: null, qty: 100, price: 900, kind: 'opening' }] },
    { isin: 'INE009A01021', txns: [{ date: '2024-01-01', qty: 40, price: 1400, kind: 'buy' }, { date: '2026-11-17', qty: -10, price: 1130, kind: 'sell' }] },
    { isin: 'INE040A01034', txns: [{ date: '2024-01-01', qty: 10, price: 700, kind: 'buy' }] },
  ];
  const ss = summarizeShares(shares, state);
  const rel = 100 * (1367 - 1344.8), infy = 30 * (1130 - 1145.1); // sold today: only the 30 kept
  assert.ok(Math.abs(ss.dayChange - (rel + infy)) < 1e-6);
  assert.ok(Math.abs(ss.dayPct - (rel + infy) / (100 * 1344.8 + 30 * 1145.1)) < 1e-12);
  const all = summarizeAll(state.holdings, shares, state);
  assert.ok(Math.abs(all.dayChange - (100 + rel + infy)) < 1e-6);
  assert.equal(summarize(state.holdings, state).dayChange, 100);
  assert.equal(summarizeShares([shares[2]], state).dayChange, null);
});

test("day's change total: up-to-date funds only; a late fund shows its own last move; GIFT City funds never count", async () => {
  const { summarize, holdingStats } = await import('../js/calc.js');
  const fresh = { code: 'a', name: 'Axis Small Cap', nav: 137.78, navDate: '2026-12-03', prevNav: 137.44, prevNavDate: '2026-12-02' };
  const late = { code: 'p', name: 'Parag Parikh Flexi Cap', nav: 96.5098, navDate: '2026-12-02', prevNav: 97.4443, prevNavDate: '2026-12-01' };
  const gift = { code: 'gift:DGEQ-A', name: 'DSP Global Equity Fund – Class A (Regular)', nav: 830, navDate: '2026-11-19', prevNav: 845, prevNavDate: '2026-11-17' };
  const holdings = [
    { schemeCode: 'a', folioId: 'f', txns: [{ date: '2020-01-01', units: 23193.494, amount: 999975 }] },
    { schemeCode: 'p', folioId: 'f', txns: [{ date: '2020-01-01', units: 20221.564, amount: 999950 }] },
    { schemeCode: 'gift:DGEQ-A', folioId: 'g', txns: [{ date: '2026-09-17', units: 540.833, amount: 479700 }] },
  ];
  const state = { schemes: [fresh, late, gift], holdings, navDate: '2026-12-03' };
  const sum = summarize(holdings, state);
  const axis = 23193.494 * (137.78 - 137.44);
  assert.ok(Math.abs(sum.dayChange - axis) < 1e-6); // only the up-to-date fund
  assert.ok(Math.abs(sum.dayPct - axis / (23193.494 * 137.44)) < 1e-12);
  assert.deepEqual(sum.dayLag, [{ name: 'Parag Parikh Flexi Cap', date: '2026-12-02' }]);
  assert.deepEqual(sum.dayGift, ['DSP Global Equity Fund – Class A (Regular)']);
  assert.equal(sum.dayDate, '2026-12-03');
  // Each fund's own latest move, for its row.
  const st = holdingStats(holdings[1], late, '2026-12-03');
  assert.ok(Math.abs(st.dayChange - 20221.564 * (96.5098 - 97.4443)) < 1e-6);
  assert.deepEqual([st.dayStale, st.dayGift, st.dayDate], [true, false, '2026-12-02']);
  const one = summarize([holdings[1]], state);
  assert.equal(one.dayChange, null);
  assert.ok(Math.abs(one.dayOwnChange - st.dayChange) < 1e-6);
  assert.equal(one.dayOwnDate, '2026-12-02');
  // Once its 3 Dec NAV is out, it's in the total again.
  const caught = { ...late, nav: 97.1, navDate: '2026-12-03', prevNav: 96.5098, prevNavDate: '2026-12-02' };
  const after = summarize(holdings, { ...state, schemes: [fresh, caught, gift] });
  assert.equal(after.dayLag.length, 0);
  assert.ok(Math.abs(after.dayChange - (axis + 20221.564 * (97.1 - 96.5098))) < 1e-6);
  // No GIFT City fund held: no GIFT note.
  assert.deepEqual(summarize(holdings.slice(0, 2), state).dayGift, []);
});

test('latest NAV day ignores liquid / overnight funds (NAVs dated ahead) and GIFT City funds', async () => {
  const { latestNavDay } = await import('../js/calc.js');
  const eq = { code: '1', category: 'Flexi Cap', navDate: '2026-12-04' };
  const liquid = { code: '2', category: 'Liquid', amfiCategory: 'Debt Scheme - Liquid Fund', navDate: '2026-12-06' }; // Friday: Sunday's NAV out
  const overnight = { code: '3', category: 'Overnight', navDate: '2026-12-06' };
  const gift = { code: 'gift:DGEQ-A', category: 'Global', navDate: '2026-12-02' };
  assert.equal(latestNavDay([eq, liquid, overnight, gift]), '2026-12-04');
  assert.equal(latestNavDay([liquid, gift]), '2026-12-06'); // only daily funds: they set it
  assert.equal(latestNavDay([gift]), '2026-12-02');
  assert.equal(latestNavDay([]), null);
});

test('NAV re-check: every 3 hours until today’s NAV; every 15 minutes while the previous NAV is missing', async () => {
  const { needsNav } = await import('../js/mf.js');
  const now = Date.parse('2026-12-04T10:00:00Z'); // 15:30 IST
  const ago = (min) => new Date(now - min * 60e3).toISOString();
  const s = { navDate: '2026-12-03', nav: 100, prevNav: 99, prevNavDate: '2026-12-02' };
  assert.equal(needsNav({ ...s, checkedOn: ago(60) }, now), false);
  assert.equal(needsNav({ ...s, checkedOn: ago(200) }, now), true);
  assert.equal(needsNav({ ...s, prevNav: null, checkedOn: ago(10) }, now), false);
  assert.equal(needsNav({ ...s, prevNav: null, checkedOn: ago(20) }, now), true);
  assert.equal(needsNav({ ...s, navDate: '2026-12-04', checkedOn: ago(1) }, now), false); // today's NAV and the previous one: done
  assert.equal(needsNav({ ...s, navDate: '2026-12-04', prevNav: null, checkedOn: ago(20) }, now), true);
});

test('fund category sort: Small, Mid, Large & Mid, Large, then the rest A–Z', async () => {
  const { categorySortKey } = await import('../js/calc.js');
  const cats = ['Flexi Cap', 'Large Cap', 'Contra', 'Large & Mid Cap', 'Liquid', 'Small Cap', 'Mid Cap', 'Balanced Advantage', 'Large Cap / Index', 'ELSS- Tax Saver', 'Multi Cap', 'Medium Duration', 'Global', ''];
  const asc = [...cats].sort((a, b) => categorySortKey(a).localeCompare(categorySortKey(b)));
  assert.deepEqual(asc, ['Small Cap', 'Mid Cap', 'Large & Mid Cap', 'Large Cap', 'Large Cap / Index',
    'Balanced Advantage', 'Contra', 'ELSS- Tax Saver', 'Flexi Cap', 'Global', 'Liquid', 'Medium Duration', 'Multi Cap', '']);
  assert.ok(categorySortKey(undefined) > categorySortKey('Multi Cap')); // no category: last
});

test('funds table: one scheme in several folios shows the latest purchase across them', async () => {
  const { schemeSummary } = await import('../js/calc.js');
  const sc = { code: 'x', name: 'Parag Parikh Flexi Cap', nav: 100, navDate: '2026-12-18' };
  const holdings = [
    { schemeCode: 'x', folioId: 'f1', txns: [{ date: '2024-01-05', units: 10, amount: 800 }, { date: '2025-06-05', units: 10, amount: 900 }] },
    { schemeCode: 'x', folioId: 'f2', txns: [{ date: '2026-03-10', units: 5, amount: 450 }] },
    // a later purchase that was reversed (bounced) doesn't count
    { schemeCode: 'x', folioId: 'f3', txns: [{ date: '2023-01-01', units: 2, amount: 150 }, { date: '2026-11-01', units: 3, amount: 300 }, { date: '2026-11-03', units: -3, amount: -300 }] },
  ];
  const [row] = schemeSummary(holdings, { schemes: [sc], holdings, navDate: '2026-12-18' });
  assert.equal(row.lastBuy, '2026-03-10');
  assert.equal(row.folios, 3);
  assert.equal(row.units, 27);
});
