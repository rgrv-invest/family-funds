// Statement PDF (see js/statement.js for the data). No libraries: a small PDF 1.7 writer with the
// standard fonts (nothing embedded), built in the browser; nothing is uploaded.
//
// Machine-readable by design:
//  1. Every body line is one record: a TAG, then fields separated by " | ". Lines starting with "#"
//     name the columns of the records that follow. Key=value records (FOLIO, SCHEME, ACCOUNT, SHARE,
//     SECTION, CONT, NOTE) describe what comes next. Dates are YYYY-MM-DD, numbers have no thousands
//     separators, NA means empty, Y/N for yes/no. Each line is drawn as a single text run.
//  2. The same data, exactly, is attached inside the PDF as statement.json (an embedded file), so a
//     parser can skip text extraction altogether.
import { STATEMENT_FORMAT, STATEMENT_VERSION } from './statement.js';

// ---------- text helpers ----------
const ASCII = { '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '₹': 'INR', '×': 'x', '…': '...', ' ': ' ' };
const ascii = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, (c) => ASCII[c] ?? '?');
// Empty is "NA", not "-": text extractors join a line ending in "-" to the next one (as a hyphenated
// word), so no field may end with a hyphen either.
const field = (v) => ascii(v === null || v === undefined || v === '' ? 'NA' : v).replace(/\|/g, '/').trim().replace(/-+$/, '').trim() || 'NA';
const num = (v, dp) => (v == null || !isFinite(v) ? 'NA' : Number(v).toFixed(dp));
const yn = (v) => (v == null ? 'NA' : v ? 'Y' : 'N');
const pdfStr = (s) => `(${ascii(s).replace(/[\\()]/g, (c) => `\\${c}`)})`;

// A record line: TAG | a | b ... with single spaces only. Padding columns with extra spaces looks
// tidier but makes some text extractors (plain pdftotext, for one) split a row into separate blocks.
const rec = (tag, values) => [tag, ...values.map(field)].join(' | ');
const kv = (tag, pairs) => [tag, ...pairs.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${field(v)}`)].join(' | ');

// ---------- column layouts ----------
const MF_SUM = { head: ['UNITS', 'NAV', 'NAV_DATE', 'INVESTED', 'CURRENT_VALUE', 'GAIN', 'GAIN_PCT', 'XIRR_PCT', 'DAY_CHANGE', 'DAY_CHANGE_DATE', 'IN_DAY_TOTAL', 'LAST_PURCHASE'], w: [13, 11, 10, 13, 13, 13, 8, 8, 11, 15, 12, 13] };
const MF_TXN = { head: ['DATE', 'TYPE', 'AMOUNT', 'UNITS', 'PRICE', 'BALANCE_UNITS', 'USD', 'INR_ESTIMATED'], w: [10, 10, 13, 13, 11, 13, 11, 13] };
const SH_SUM = { head: ['QTY', 'AVG_COST', 'PRICE', 'PRICE_DATE', 'INVESTED', 'CURRENT_VALUE', 'GAIN', 'GAIN_PCT', 'XIRR_PCT', 'DAY_CHANGE', 'FIRST_BOUGHT'], w: [11, 11, 11, 10, 13, 13, 13, 8, 8, 11, 12] };
const SH_TXN = { head: ['DATE', 'TYPE', 'QTY', 'PRICE', 'AMOUNT', 'BALANCE_QTY'], w: [10, 10, 11, 11, 13, 11] };
const SH_DIV = { head: ['DATE', 'AMOUNT'], w: [10, 13] };
const TOT_MF = { head: ['INVESTED', 'CURRENT_VALUE', 'GAIN', 'GAIN_PCT', 'XIRR_PCT', 'DAY_CHANGE', 'DAY_CHANGE_DATE'], w: [13, 13, 13, 8, 8, 11, 15] };
const TOT_SH = { head: ['INVESTED', 'CURRENT_VALUE', 'GAIN', 'GAIN_PCT', 'XIRR_PCT', 'DAY_CHANGE', 'PRICE_DATE', 'WITHOUT_BUY_PRICE'], w: [13, 13, 13, 8, 8, 11, 10, 17] };
const head = (tag, L) => rec(`#${tag}`, L.head, L.w);

// ---------- statement -> lines ----------
// Each line: { text, style } with style head | folio | scheme | sum | row | total | note | section
function fundLines(m) {
  const out = [];
  const L = (text, style = 'row', keep = 0) => out.push({ text, style, keep });
  const mf = m.mutualFunds;
  L(kv('SECTION', [['type', 'MUTUAL_FUNDS'], ['member', m.member], ['portfolios', m.portfolios.join(', ')], ['folios', mf.folios.length]]), 'section');
  if (!mf.folios.length) L(kv('NOTE', [['text', 'No mutual fund folios']]), 'note');
  for (const f of mf.folios) {
    for (const s of f.schemes) {
      L(kv('FOLIO', [['folio_no', f.folioNo], ['amc', f.amc], ['holder', f.holder], ['portfolio', f.portfolio]]), 'folio', 6);
      L(kv('SCHEME', [['name', s.name], ['code', s.schemeCode], ['isin', s.isin], ['category', s.category], ['asset_class', s.assetClass], ['status', s.status],
        ...(s.navUsd != null ? [['nav_usd', s.navUsd], ['usd_inr', s.usdInr], ['usd_inr_date', s.usdInrDate]] : [])]), 'scheme');
      L(head('SUMMARY', MF_SUM), 'head');
      L(rec('SUMMARY', [num(s.units, 3), num(s.nav, 4), s.navDate, num(s.invested, 2), num(s.currentValue, 2), num(s.gain, 2), num(s.gainPct, 2), num(s.xirrPct, 2),
        num(s.dayChange, 2), s.dayChangeDate, s.dayChange == null ? 'NA' : yn(s.inDayTotal), s.lastPurchase], MF_SUM.w), 'sum');
      L(head('TXN', MF_TXN), 'head');
      for (const t of s.transactions) {
        L(rec('TXN', [t.date, t.type, num(t.amount, 2), num(t.units, 3), num(t.price, 4), num(t.balanceUnits, 3), t.usd != null ? num(t.usd, 2) : 'NA', t.usd != null ? yn(t.inrEstimated) : 'NA'], MF_TXN.w));
        out[out.length - 1].cont = { text: kv('CONT', [['folio_no', f.folioNo], ['scheme_code', s.schemeCode]]), head: head('TXN', MF_TXN) };
      }
      L('', 'gap');
    }
  }
  L(head('TOTAL', TOT_MF), 'head', 2);
  const t = mf.totals;
  L(rec('TOTAL', [num(t.invested, 2), num(t.currentValue, 2), num(t.gain, 2), num(t.gainPct, 2), num(t.xirrPct, 2), num(t.dayChange, 2), t.dayChangeDate], TOT_MF.w), 'total');
  if (t.notInDayTotal.length) L(kv('NOTE', [['not_in_day_total', t.notInDayTotal.join('; ')]]), 'note');
  return out;
}

function shareLines(m) {
  const out = [];
  const L = (text, style = 'row', keep = 0) => out.push({ text, style, keep });
  const sh = m.shares;
  L(kv('SECTION', [['type', 'SHARES'], ['member', m.member], ['portfolios', m.portfolios.join(', ')], ['accounts', sh.accounts.length]]), 'section');
  if (!sh.accounts.length) L(kv('NOTE', [['text', 'No shares']]), 'note');
  for (const a of sh.accounts) {
    L(kv('ACCOUNT', [['broker', a.broker], ['dp_id', a.dpId], ['client_id', a.clientId], ['broker_client_id', a.brokerClientId], ['holder', a.holder]]), 'folio', 7);
    for (const h of a.holdings) {
      L(kv('SHARE', [['name', h.name], ['symbol', h.symbol], ['isin', h.isin], ['sector', h.sector], ['market_cap', h.marketCap], ['portfolio', h.portfolio], ['status', h.status]]), 'scheme', 5);
      L(head('SUMMARY', SH_SUM), 'head');
      L(rec('SUMMARY', [num(h.qty, 3), num(h.avgCost, 4), num(h.price, 2), h.priceDate, num(h.invested, 2), num(h.currentValue, 2), num(h.gain, 2), num(h.gainPct, 2),
        h.xirrPct != null ? num(h.xirrPct, 2) : h.xirrNote ? h.xirrNote.toUpperCase() : 'NA', num(h.dayChange, 2), h.firstBought], SH_SUM.w), 'sum');
      L(head('TXN', SH_TXN), 'head');
      for (const t of h.transactions) {
        L(rec('TXN', [t.date, t.type, num(t.qty, 3), num(t.price, 4), num(t.amount, 2), num(t.balanceQty, 3)], SH_TXN.w), 'row');
        out[out.length - 1].cont = { text: kv('CONT', [['isin', h.isin]]), head: head('TXN', SH_TXN) };
      }
      if (h.dividends.length) {
        L(head('DIVIDEND', SH_DIV), 'head', 1);
        for (const d of h.dividends) {
          L(rec('DIVIDEND', [d.date, num(d.amount, 2)], SH_DIV.w), 'row');
          out[out.length - 1].cont = { text: kv('CONT', [['isin', h.isin]]), head: head('DIVIDEND', SH_DIV) };
        }
      }
      L('', 'gap');
    }
  }
  L(head('TOTAL', TOT_SH), 'head', 2);
  const t = sh.totals;
  L(rec('TOTAL', [num(t.invested, 2), num(t.currentValue, 2), num(t.gain, 2), num(t.gainPct, 2), t.xirrPct != null ? num(t.xirrPct, 2) : t.xirrNote ? t.xirrNote.toUpperCase() : 'NA',
    num(t.dayChange, 2), t.priceDate, t.withoutBuyPrice], TOT_SH.w), 'total');
  return out;
}

// ---------- layout: lines -> pages ----------
const W = 842, H = 595, M = 28;            // A4 landscape, points
const LEAD = 9.4, TOP = H - 64, BOTTOM = 34;
const STYLE = {
  section: { font: 'F4', size: 7.5, band: 0.88 }, folio: { font: 'F4', size: 7, band: 0.93 }, scheme: { font: 'F4', size: 7 },
  head: { font: 'F3', size: 6.5, gray: 0.42 }, sum: { font: 'F4', size: 7 }, row: { font: 'F3', size: 7 },
  total: { font: 'F4', size: 7.5, band: 0.93 }, note: { font: 'F3', size: 7, gray: 0.3 }, gap: { font: 'F3', size: 7 },
};

function paginate(sections, stmt) {
  const pages = [];
  for (const sec of sections) {
    let page = null, y = 0;
    const fresh = (cont) => {
      page = { ops: [], label: sec.label, member: sec.member };
      pages.push(page);
      y = TOP;
      if (cont) { draw(cont.text, 'note'); draw(cont.head, 'head'); }
    };
    const draw = (text, style) => {
      const st = STYLE[style];
      if (st.band) page.ops.push(`${st.band} g ${M - 3} ${(y - 2.4).toFixed(2)} ${W - 2 * M + 6} ${LEAD} re f`);
      // One record = one line: a line too long for the page is set smaller (Courier is 0.6 em wide).
      const size = Math.min(st.size, (W - 2 * M) / (0.6 * Math.max(1, ascii(text).length)));
      if (text) page.ops.push(`${st.gray ?? 0} g BT /${st.font} ${size.toFixed(2)} Tf ${M} ${y.toFixed(2)} Td ${pdfStr(text)} Tj ET`);
      y -= style === 'gap' ? LEAD * 0.6 : LEAD;
    };
    fresh(null);
    sec.lines.forEach((ln, i) => {
      // Keep a block's first lines together (a folio's header, summary and column names).
      const need = 1 + (ln.keep || 0);
      if (y - need * LEAD < BOTTOM) fresh(ln.style === 'row' && sec.lines[i - 1]?.cont ? sec.lines[i - 1].cont : null);
      draw(ln.text, ln.style);
    });
  }
  // Page header and footer, now that the page count is known.
  pages.forEach((p, i) => {
    p.ops.unshift(
      `0 g BT /F2 13 Tf ${M} ${H - 34} Td ${pdfStr('Family Funds statement')} Tj ET`,
      `0.25 g BT /F1 8 Tf ${M} ${H - 47} Td ${pdfStr(`${stmt.title} | ${p.member} | ${p.label} | Generated ${stmt.generatedOn} | NAVs as of ${stmt.navDate || 'NA'} | Share prices as of ${stmt.priceDate || 'NA'} | Amounts in INR`)} Tj ET`,
      `0.75 G 0.5 w ${M} ${H - 54} m ${W - M} ${H - 54} l S`,
    );
    p.ops.push(
      `0.75 G 0.5 w ${M} 26 m ${W - M} 26 l S`,
      `0.45 g BT /F3 6.5 Tf ${M} 16 Td ${pdfStr(`${STATEMENT_FORMAT} v${STATEMENT_VERSION} | ${p.member} | ${p.label} | page ${i + 1} of ${pages.length} | full data attached as statement.json`)} Tj ET`,
    );
  });
  return pages;
}

// ---------- PDF writer ----------
const enc = new TextEncoder();
function pdfBytes(pages, { title, json }) {
  const objs = [];            // index = object number - 1; each a string or Uint8Array parts
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const fonts = { F1: 'Helvetica', F2: 'Helvetica-Bold', F3: 'Courier', F4: 'Courier-Bold' };
  const fontRefs = Object.entries(fonts).map(([k, base]) => `/${k} ${add(`<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`)} 0 R`).join(' ');
  const kids = pages.map((p) => {
    const content = p.ops.join('\n');
    const c = add(`<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << ${fontRefs} >> >> /Contents ${c} 0 R >>`);
  });
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const data = enc.encode(json);
  const ef = add([`<< /Type /EmbeddedFile /Subtype /application#2Fjson /Length ${data.length} /Params << /Size ${data.length} >> >>\nstream\n`, data, '\nendstream']);
  const fs = add(`<< /Type /Filespec /F (statement.json) /UF (statement.json) /AFRelationship /Data /Desc (${STATEMENT_FORMAT} v${STATEMENT_VERSION}: the full statement data) /EF << /F ${ef} 0 R /UF ${ef} 0 R >> >>`);
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R /Names << /EmbeddedFiles << /Names [(statement.json) ${fs} 0 R] >> >> /AF [${fs} 0 R] /Lang (en-IN) >>`;
  const info = add(`<< /Title ${pdfStr(title)} /Subject ${pdfStr(`${STATEMENT_FORMAT} v${STATEMENT_VERSION}`)} /Creator (Family Funds) /Producer (Family Funds) >>`);

  const parts = [enc.encode('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')];
  let offset = parts[0].length;
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(offset);
    const chunks = [`${i + 1} 0 obj\n`, ...(Array.isArray(body) ? body : [body]), '\nendobj\n'].map((c) => (typeof c === 'string' ? enc.encode(c) : c));
    for (const c of chunks) { parts.push(c); offset += c.length; }
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(enc.encode(xref));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// statement (from buildStatement) -> PDF bytes. One section of mutual funds, then one of shares,
// per member; each section starts on a new page.
export function statementPdf(stmt) {
  const sections = stmt.members.flatMap((m) => [
    { member: m.member, label: 'MUTUAL FUNDS', lines: fundLines(m) },
    { member: m.member, label: 'SHARES', lines: shareLines(m) },
  ]);
  return pdfBytes(paginate(sections, stmt), { title: `Family Funds statement - ${stmt.title} - ${stmt.generatedOn}`, json: JSON.stringify(stmt, null, 1) });
}
