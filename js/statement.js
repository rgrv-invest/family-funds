// Portfolio / family statement: the data behind the "Download" PDF (js/pdf.js draws it).
// One section ("sheet") of mutual funds and one of shares per member. Mutual funds are laid out like
// a CAS: each folio and scheme with a summary row, followed by its transactions. Everything the app
// shows is computed here from the state already loaded: no extra reads.
import {
  holdingStats, summarize, summarizeShares, shareStats, shareInfo, priceOf, prevPriceOf, portfoliosOfMember,
} from './calc.js';

export const STATEMENT_FORMAT = 'family-funds-statement';
export const STATEMENT_VERSION = 1;

const rnd2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
const rnd4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 1e4) / 1e4);
const pct100 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 1e4) / 100); // 0.1234 -> 12.34

// Mutual fund folios (with every scheme in them, held or fully redeemed) for a set of portfolios.
function fundsSection(state, folios, portfolioName) {
  const schemeBy = Object.fromEntries(state.schemes.map((s) => [s.code, s]));
  const out = [];
  const allHoldings = [];
  for (const f of folios) {
    const hs = state.holdings.filter((h) => h.folioId === f.id);
    const schemes = [];
    for (const h of hs) {
      const sc = schemeBy[h.schemeCode];
      if (!sc) continue;
      allHoldings.push(h);
      const st = holdingStats(h, sc, state.navDate);
      const sum = summarize([h], state);
      let bal = 0;
      const txns = [...h.txns].sort((a, b) => a.date.localeCompare(b.date) || b.units - a.units).map((t) => {
        bal += t.units;
        return {
          date: t.date,
          type: t.units > 0 ? 'PURCHASE' : t.units < 0 ? 'REDEMPTION' : 'PAYOUT',
          amount: rnd2(t.amount), units: rnd4(t.units),
          price: t.units ? rnd4(Math.abs(t.amount / t.units)) : null,
          balanceUnits: rnd4(bal),
          ...(t.usd != null ? { usd: rnd2(t.usd), inrEstimated: !!t.inrEstimated } : {}),
        };
      });
      schemes.push({
        schemeCode: sc.code, isin: sc.isin || null, name: sc.name, amc: sc.amc || f.amc, assetClass: sc.assetClass || null, category: sc.category || null,
        status: st.units > 1e-6 ? 'HELD' : 'CLOSED',
        units: rnd4(st.units), nav: rnd4(sc.nav), navDate: sc.navDate || null,
        ...(sc.navUsd != null ? { navUsd: sc.navUsd, usdInr: sc.usdInr, usdInrDate: sc.usdInrDate || null } : {}),
        invested: rnd2(st.invested), currentValue: rnd2(st.current), gain: rnd2(st.current - st.invested),
        gainPct: st.invested ? pct100((st.current - st.invested) / st.invested) : null, xirrPct: pct100(sum.xirr),
        dayChange: st.units > 1e-6 ? rnd2(st.dayChange) : null, dayChangeDate: st.units > 1e-6 && st.dayChange != null ? sc.navDate : null,
        inDayTotal: st.units > 1e-6 && st.dayChange != null && !st.dayStale && !st.dayGift,
        lastPurchase: st.lastBuy, transactions: txns,
      });
    }
    out.push({ folioNo: f.folioNo, amc: f.amc, holder: f.holder, portfolio: portfolioName(f), schemes });
  }
  const t = summarize(allHoldings, state);
  return {
    folios: out,
    totals: {
      invested: rnd2(t.invested), currentValue: rnd2(t.current), gain: rnd2(t.gain), gainPct: pct100(t.gainPct), xirrPct: pct100(t.xirr),
      dayChange: rnd2(t.dayChange), dayChangeDate: t.dayChange != null ? state.navDate : null,
      notInDayTotal: [...(t.dayLag || []).map((x) => x.name), ...(t.dayGift || [])],
    },
  };
}

// Shares by demat account: each share's summary, then its transactions and dividends.
function sharesSection(state, shares, portfolioName) {
  const valueDate = state.prices?.date || state.navDate;
  const byDemat = new Map();
  for (const sh of shares) {
    if (!(sh.txns || []).length) continue;
    (byDemat.get(sh.dematId) || byDemat.set(sh.dematId, []).get(sh.dematId)).push(sh);
  }
  const accounts = [...byDemat].map(([dematId, list]) => {
    const d = state.demats.find((x) => x.id === dematId) || {};
    return {
      broker: d.broker || null, dpId: d.dpId || null, clientId: d.clientId || null, brokerClientId: d.brokerClientId || null, holder: d.holderName || null,
      holdings: list.map((sh) => {
        const price = priceOf(state, sh.isin), info = shareInfo(state, sh);
        const st = shareStats(sh, price, valueDate, prevPriceOf(state, sh.isin));
        let bal = 0;
        const txns = [...sh.txns].sort((a, b) => (a.date || '').localeCompare(b.date || '') || b.qty - a.qty).map((t) => {
          bal += t.qty;
          return { date: t.date || null, type: String(t.kind || (t.qty > 0 ? 'buy' : 'sell')).toUpperCase(), qty: rnd4(t.qty), price: rnd4(t.price), amount: t.price != null ? rnd2(Math.abs(t.qty * t.price)) : null, balanceQty: rnd4(bal) };
        });
        return {
          name: info.name, symbol: info.symbol || null, isin: sh.isin, sector: info.sector, marketCap: info.cap, portfolio: portfolioName(sh),
          status: st.held ? 'HELD' : 'SOLD',
          qty: rnd4(st.qty), avgCost: rnd4(st.avgPrice), price: st.held ? rnd4(price) : null, priceDate: st.held && price != null ? valueDate : null,
          invested: rnd2(st.invested), currentValue: rnd2(st.current), gain: rnd2(st.gain), gainPct: pct100(st.gainPct),
          xirrPct: pct100(st.xirr), xirrNote: st.xirrNote || null, dayChange: rnd2(st.dayChange), firstBought: st.firstBought || null,
          transactions: txns, dividends: (sh.dividends || []).map((x) => ({ date: x.date, amount: rnd2(x.amount) })),
        };
      }),
    };
  });
  const t = summarizeShares(shares.filter((sh) => (sh.txns || []).reduce((a, x) => a + x.qty, 0) > 1e-9), state);
  return {
    accounts,
    totals: {
      invested: rnd2(t.invested), currentValue: rnd2(t.current), gain: rnd2(t.gain), gainPct: pct100(t.gainPct), xirrPct: pct100(t.xirr), xirrNote: t.xirrNote || null,
      dayChange: rnd2(t.dayChange), priceDate: valueDate || null, withoutBuyPrice: t.missingCost || 0,
    },
  };
}

// scope: { portfolioId } for one portfolio, or { family: true } for every member (plus anything
// unassigned). today: 'YYYY-MM-DD' of the download.
export function buildStatement(state, scope, today) {
  const portfolioById = (id) => state.portfolios.find((p) => p.id === id);
  const memberById = (id) => state.members.find((m) => m.id === id);
  const portfolioName = (x) => portfolioById(x.portfolioId)?.name || 'Unassigned';
  const memberBlock = (name, pids, { unassigned = false } = {}) => {
    const set = new Set(pids);
    const inScope = (x) => (unassigned ? !x.portfolioId || !portfolioById(x.portfolioId) : set.has(x.portfolioId));
    const folios = state.folios.filter(inScope).map((f) => ({ ...f, holder: unassigned ? f.holder : name }));
    return {
      member: name,
      portfolios: unassigned ? ['Unassigned'] : pids.map((id) => portfolioById(id)?.name),
      mutualFunds: fundsSection(state, folios, portfolioName),
      shares: sharesSection(state, state.shares.filter(inScope), portfolioName),
    };
  };
  let members, title;
  if (scope.portfolioId) {
    const p = portfolioById(scope.portfolioId);
    const m = memberById(p?.memberId);
    title = `${m?.name || ''} - ${p?.name || ''}`;
    members = [memberBlock(m?.name || '', [scope.portfolioId])];
  } else {
    title = 'Family overview';
    members = state.members.map((m) => memberBlock(m.name, portfoliosOfMember(state, m.id).map((p) => p.id)));
    const un = memberBlock('Unassigned', [], { unassigned: true });
    if (un.mutualFunds.folios.length || un.shares.accounts.length) members.push(un);
  }
  return {
    format: STATEMENT_FORMAT, version: STATEMENT_VERSION,
    title, scope: scope.portfolioId ? 'portfolio' : 'family', generatedOn: today,
    navDate: state.navDate || null, priceDate: state.prices?.date || null, currency: 'INR',
    members,
  };
}
