// Statement as an Excel workbook (data from js/statement.js, file from js/xlsx-write.js).
//
// Sheets, in order:
//   "<Member> - Mutual funds" and "<Member> - Shares" for each member (one pair for a portfolio):
//     laid out like a CAS. Column A says what each row is: FOLIO (folio and scheme), SUMMARY, TXN,
//     ACCOUNT, SHARE, DIVIDEND, TOTAL, NOTE; a grey row above each group names its columns.
//   "Funds", "Fund transactions", "Shares", "Share transactions", "Dividends": the same data as flat
//     tables, one row per holding or transaction, with the member and folio / account on every row:
//     the easiest input for a program (filters and the first row frozen).
//   "Read me": what each sheet and column is.
// Numbers are numbers, dates are dates, percentages are fractions shown as % (0.1234 = 12.34%).
import { STATEMENT_FORMAT, STATEMENT_VERSION } from './statement.js';
import { xlsxBytes } from './xlsx-write.js';

const n = (v, s) => ({ v: v ?? null, s });
const d = (v, s = 'date') => ({ v: v ?? null, s });
const p = (v, s = 'pct') => ({ v: v == null ? null : v / 100, s });
const t = (v, s = 'default') => ({ v: v ?? null, s });
const yn = (v) => (v == null ? null : v ? 'Y' : 'N');
const head = (cols) => cols.map((c) => t(c, 'head'));

// ---------- CAS-style sheets ----------
function fundsSheet(stmt, m) {
  const rows = [
    [t('Family Funds statement - mutual funds', 'title')],
    [t('Member', 'muted'), t(m.member, 'bold'), null, t('Portfolios', 'muted'), t(m.portfolios.join(', '))],
    [t('Generated', 'muted'), d(stmt.generatedOn), null, t('NAVs as of', 'muted'), d(stmt.navDate), null, t('Amounts in', 'muted'), t('INR')],
    [],
  ];
  const mf = m.mutualFunds;
  if (!mf.folios.length) rows.push([t('NOTE'), t('No mutual fund folios')]);
  for (const f of mf.folios) {
    for (const s of f.schemes) {
      rows.push(head(['RECORD', 'Folio no', 'AMC', 'Holder', 'Portfolio', 'Scheme', 'Scheme code', 'ISIN', 'Category', 'Asset class', 'Status', 'NAV (USD)', 'USD/INR']));
      rows.push([t('FOLIO', 'band'), t(f.folioNo, 'band'), t(f.amc, 'band'), t(f.holder, 'band'), t(f.portfolio, 'band'), t(s.name, 'band'), t(s.schemeCode, 'band'), t(s.isin, 'band'),
        t(s.category, 'band'), t(s.assetClass, 'band'), t(s.status, 'band'), n(s.navUsd, 'band'), n(s.usdInr, 'band')]);
      rows.push(head(['RECORD', 'Units', 'NAV', 'NAV date', 'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR', "Day's change", "Day's change date", 'In day total', 'Last purchase']));
      rows.push([t('SUMMARY', 'bold'), n(s.units, 'units'), n(s.nav, 'nav'), d(s.navDate), n(s.invested, 'amount'), n(s.currentValue, 'amount'), n(s.gain, 'amount'), p(s.gainPct), p(s.xirrPct),
        n(s.dayChange, 'amount'), d(s.dayChangeDate), t(s.dayChange == null ? null : yn(s.inDayTotal)), d(s.lastPurchase)]);
      rows.push(head(['RECORD', 'Date', 'Type', 'Amount', 'Units', 'Price', 'Balance units', 'Amount (USD)', 'INR estimated']));
      for (const x of s.transactions) {
        rows.push([t('TXN'), d(x.date), t(x.type), n(x.amount, 'amount'), n(x.units, 'units'), n(x.price, 'nav'), n(x.balanceUnits, 'units'), n(x.usd, 'amount'), t(x.usd != null ? yn(x.inrEstimated) : null)]);
      }
      rows.push([]);
    }
  }
  const tt = mf.totals;
  rows.push(head(['RECORD', 'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR', "Day's change", "Day's change date"]));
  rows.push([t('TOTAL', 'band'), n(tt.invested, 'tamount'), n(tt.currentValue, 'tamount'), n(tt.gain, 'tamount'), p(tt.gainPct, 'tpct'), p(tt.xirrPct, 'tpct'), n(tt.dayChange, 'tamount'), d(tt.dayChangeDate, 'tdate')]);
  if (tt.notInDayTotal.length) rows.push([t('NOTE'), t(`Not in the day's change total: ${tt.notInDayTotal.join('; ')}`)]);
  return { name: `${m.member} - Mutual funds`, rows, widths: [11, 14, 13, 13, 13, 44, 14, 14, 16, 13, 15, 13, 13] };
}

function sharesSheet(stmt, m) {
  const rows = [
    [t('Family Funds statement - shares', 'title')],
    [t('Member', 'muted'), t(m.member, 'bold'), null, t('Portfolios', 'muted'), t(m.portfolios.join(', '))],
    [t('Generated', 'muted'), d(stmt.generatedOn), null, t('Prices as of', 'muted'), d(stmt.priceDate), null, t('Amounts in', 'muted'), t('INR')],
    [],
  ];
  const sh = m.shares;
  if (!sh.accounts.length) rows.push([t('NOTE'), t('No shares')]);
  for (const a of sh.accounts) {
    rows.push(head(['RECORD', 'Broker', 'DP ID', 'Client ID', 'Broker client ID', 'Holder']));
    rows.push([t('ACCOUNT', 'band'), t(a.broker, 'band'), t(a.dpId, 'band'), t(a.clientId, 'band'), t(a.brokerClientId, 'band'), t(a.holder, 'band')]);
    rows.push([]);
    for (const h of a.holdings) {
      rows.push(head(['RECORD', 'Share', 'Symbol', 'ISIN', 'Sector', 'Market cap', 'Portfolio', 'Status']));
      rows.push([t('SHARE', 'bold'), t(h.name, 'bold'), t(h.symbol), t(h.isin), t(h.sector), t(h.marketCap), t(h.portfolio), t(h.status)]);
      rows.push(head(['RECORD', 'Quantity', 'Avg cost', 'Price', 'Price date', 'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR', 'XIRR note', "Day's change", 'First bought']));
      rows.push([t('SUMMARY', 'bold'), n(h.qty, 'units'), n(h.avgCost, 'nav'), n(h.price, 'amount'), d(h.priceDate), n(h.invested, 'amount'), n(h.currentValue, 'amount'), n(h.gain, 'amount'),
        p(h.gainPct), p(h.xirrPct), t(h.xirrNote), n(h.dayChange, 'amount'), d(h.firstBought)]);
      rows.push(head(['RECORD', 'Date', 'Type', 'Quantity', 'Price', 'Amount', 'Balance quantity']));
      for (const x of h.transactions) rows.push([t('TXN'), d(x.date), t(x.type), n(x.qty, 'units'), n(x.price, 'nav'), n(x.amount, 'amount'), n(x.balanceQty, 'units')]);
      if (h.dividends.length) {
        rows.push(head(['RECORD', 'Date', 'Amount']));
        for (const x of h.dividends) rows.push([t('DIVIDEND'), d(x.date), n(x.amount, 'amount')]);
      }
      rows.push([]);
    }
  }
  const tt = sh.totals;
  rows.push(head(['RECORD', 'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR', "Day's change", 'Price date', 'Shares without a buy price']));
  rows.push([t('TOTAL', 'band'), n(tt.invested, 'tamount'), n(tt.currentValue, 'tamount'), n(tt.gain, 'tamount'), p(tt.gainPct, 'tpct'), tt.xirrPct != null ? p(tt.xirrPct, 'tpct') : t(tt.xirrNote, 'band'),
    n(tt.dayChange, 'tamount'), d(tt.priceDate, 'tdate'), n(tt.withoutBuyPrice, 'band')]);
  return { name: `${m.member} - Shares`, rows, widths: [11, 30, 13, 15, 22, 13, 15, 13, 11, 11, 11, 13, 13] };
}

// ---------- flat tables ----------
function flat(name, cols, rows, widths) {
  return { name, rows: [head(cols), ...rows], widths, freeze: 1, filter: true };
}
function flatSheets(stmt) {
  const funds = [], ftx = [], shares = [], stx = [], divs = [];
  for (const m of stmt.members) {
    for (const f of m.mutualFunds.folios) {
      for (const s of f.schemes) {
        funds.push([t(m.member), t(f.portfolio), t(f.folioNo), t(f.amc), t(f.holder), t(s.name), t(s.schemeCode), t(s.isin), t(s.category), t(s.assetClass), t(s.status),
          n(s.units, 'units'), n(s.nav, 'nav'), d(s.navDate), n(s.navUsd, 'nav'), n(s.usdInr, 'nav'), n(s.invested, 'amount'), n(s.currentValue, 'amount'), n(s.gain, 'amount'),
          p(s.gainPct), p(s.xirrPct), n(s.dayChange, 'amount'), d(s.dayChangeDate), t(s.dayChange == null ? null : yn(s.inDayTotal)), d(s.lastPurchase)]);
        for (const x of s.transactions) {
          ftx.push([t(m.member), t(f.portfolio), t(f.folioNo), t(s.name), t(s.schemeCode), t(s.isin), d(x.date), t(x.type), n(x.amount, 'amount'), n(x.units, 'units'), n(x.price, 'nav'),
            n(x.balanceUnits, 'units'), n(x.usd, 'amount'), t(x.usd != null ? yn(x.inrEstimated) : null)]);
        }
      }
    }
    for (const a of m.shares.accounts) {
      for (const h of a.holdings) {
        shares.push([t(m.member), t(h.portfolio), t(a.broker), t(a.dpId), t(a.clientId), t(a.brokerClientId), t(h.name), t(h.symbol), t(h.isin), t(h.sector), t(h.marketCap), t(h.status),
          n(h.qty, 'units'), n(h.avgCost, 'nav'), n(h.price, 'amount'), d(h.priceDate), n(h.invested, 'amount'), n(h.currentValue, 'amount'), n(h.gain, 'amount'), p(h.gainPct), p(h.xirrPct),
          t(h.xirrNote), n(h.dayChange, 'amount'), d(h.firstBought)]);
        for (const x of h.transactions) {
          stx.push([t(m.member), t(h.portfolio), t(a.broker), t(a.clientId || a.brokerClientId), t(h.name), t(h.isin), d(x.date), t(x.type), n(x.qty, 'units'), n(x.price, 'nav'), n(x.amount, 'amount'), n(x.balanceQty, 'units')]);
        }
        for (const x of h.dividends) divs.push([t(m.member), t(h.portfolio), t(h.name), t(h.isin), d(x.date), n(x.amount, 'amount')]);
      }
    }
  }
  return [
    flat('Funds', ['Member', 'Portfolio', 'Folio no', 'AMC', 'Holder', 'Scheme', 'Scheme code', 'ISIN', 'Category', 'Asset class', 'Status', 'Units', 'NAV', 'NAV date', 'NAV (USD)', 'USD/INR',
      'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR', "Day's change", "Day's change date", 'In day total', 'Last purchase'], funds,
    [12, 15, 15, 13, 12, 44, 13, 14, 16, 11, 9, 13, 11, 11, 10, 10, 13, 14, 13, 9, 9, 12, 13, 9, 12]),
    flat('Fund transactions', ['Member', 'Portfolio', 'Folio no', 'Scheme', 'Scheme code', 'ISIN', 'Date', 'Type', 'Amount', 'Units', 'Price', 'Balance units', 'Amount (USD)', 'INR estimated'], ftx,
      [12, 15, 15, 44, 13, 14, 11, 12, 13, 12, 11, 13, 12, 11]),
    flat('Shares', ['Member', 'Portfolio', 'Broker', 'DP ID', 'Client ID', 'Broker client ID', 'Share', 'Symbol', 'ISIN', 'Sector', 'Market cap', 'Status', 'Quantity', 'Avg cost', 'Price', 'Price date',
      'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR', 'XIRR note', "Day's change", 'First bought'], shares,
    [12, 15, 13, 10, 11, 14, 30, 12, 14, 22, 10, 8, 11, 11, 11, 11, 13, 14, 13, 9, 9, 10, 12, 12]),
    flat('Share transactions', ['Member', 'Portfolio', 'Broker', 'Client ID', 'Share', 'ISIN', 'Date', 'Type', 'Quantity', 'Price', 'Amount', 'Balance quantity'], stx,
      [12, 15, 13, 12, 30, 14, 11, 10, 11, 11, 13, 13]),
    flat('Dividends', ['Member', 'Portfolio', 'Share', 'ISIN', 'Date', 'Amount'], divs, [12, 15, 30, 14, 11, 13]),
  ];
}

function readMe(stmt) {
  const L = (a, b = '') => [t(a, 'bold'), t(b)];
  const rows = [
    [t('Family Funds statement', 'title')],
    L('Format', `${STATEMENT_FORMAT} version ${STATEMENT_VERSION}`),
    L('Statement', stmt.title),
    [t('Generated', 'bold'), d(stmt.generatedOn)], [t('NAVs as of', 'bold'), d(stmt.navDate)], [t('Share prices as of', 'bold'), d(stmt.priceDate)],
    L('Amounts', 'Indian rupees (INR) unless the column says USD'),
    [],
    L('<Member> - Mutual funds', 'Like a CAS: for each folio and scheme, a FOLIO row, a SUMMARY row, then its TXN rows; a TOTAL row at the end. Column A says what each row is; the grey row above each group names its columns.'),
    L('<Member> - Shares', 'For each demat account an ACCOUNT row; for each share a SHARE row, a SUMMARY row, its TXN rows and DIVIDEND rows; a TOTAL row at the end.'),
    L('Funds', 'One row per folio and scheme (held or fully redeemed), with the member, portfolio and every summary figure.'),
    L('Fund transactions', 'One row per purchase (PURCHASE), redemption (REDEMPTION) or IDCW payout (PAYOUT), with the member, folio and scheme.'),
    L('Shares', 'One row per share held or sold, with the member, portfolio, demat account and every summary figure.'),
    L('Share transactions', 'One row per buy, sell, bonus, split or opening balance (OPENING: holding brought in from a statement).'),
    L('Dividends', 'One row per dividend received on a share.'),
    [],
    L('Numbers', 'Stored as numbers (no text). Percentages are fractions shown as %: 0.1234 is 12.34%. Dates are real dates (shown YYYY-MM-DD). Empty cell: not known / not applicable.'),
    L('Invested', 'Cost of the units / shares still held (oldest units sold first for funds; average cost for shares).'),
    L('Gain', 'Current value minus invested. XIRR: annualised return of the units still held (blank for shares held under a year: XIRR note YOUNG).'),
    L("Day's change", "Each fund's latest one-day move (its latest NAV against the previous one). In day total = N: its NAV for the latest NAV day isn't out yet, or it's a GIFT City fund (NAV in US$, published days late), so the TOTAL leaves it out."),
    L('Units / Amount sign', 'Purchases are positive; redemptions and sales have negative units / quantity. Amount is always the money paid or received.'),
    L('GIFT City funds', 'Scheme codes start with "gift:". NAV is the rupee NAV (NAV (USD) x USD/INR of the same day). INR estimated = Y: the rupee amount was worked out from the dollar amount at that day\'s rate.'),
  ];
  return { name: 'Read me', rows, widths: [24, 150] };
}

// statement (from buildStatement) -> .xlsx bytes
export function statementXlsx(stmt) {
  const perMember = stmt.members.flatMap((m) => [fundsSheet(stmt, m), sharesSheet(stmt, m)]);
  return xlsxBytes([...perMember, ...flatSheets(stmt), readMe(stmt)], { title: `Family Funds statement - ${stmt.title} - ${stmt.generatedOn}` });
}
