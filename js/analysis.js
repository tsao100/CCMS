// 資料模型與成本分析（以「發包控管表」為核心）
(function () {
  const colLetter = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const colNum = (c) => { let n = 0; for (const ch of c) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  const num = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : 0));

  function mkRow(r) {
    return { no: r.row_no, cells: r.cells || {}, calc: r.calc || {}, edits: r.edits || {}, isNew: !!r.is_new,
      fx: new Set((r.fx || '').split(',').filter(Boolean)) };
  }
  // 目前有效值：編輯值 > 原始輸入 > 公式快取
  const get = (r, c) => (c in r.edits ? r.edits[c] : (c in r.cells ? r.cells[c] : r.calc[c]));
  const orig = (r, c) => (c in r.cells ? r.cells[c] : r.calc[c]);
  const hasEdit = (r) => Object.keys(r.edits).length > 0;

  const fmtNum = (v, dec = 2) => {
    if (typeof v !== 'number') return v == null ? '' : String(v);
    if (Number.isInteger(v)) return v.toLocaleString('en-US');
    return v.toLocaleString('en-US', { maximumFractionDigits: dec });
  };
  const fmtBig = (v) => {
    const a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e8) return s + (a / 1e8).toFixed(2) + ' 億';
    if (a >= 1e4) return s + Math.round(a / 1e4).toLocaleString('en-US') + ' 萬';
    return s + Math.round(a).toLocaleString('en-US');
  };
  const monthLabel = (v) => (typeof v === 'number' ? v.toFixed(2) : v == null ? '' : String(v).replace(/\s+/g, ''));

  // 估驗月份區塊：第2列標題為「估驗數量」的欄位 = 數量欄，其後一欄 = 金額欄
  function findBlocks(meta) {
    const out = []; const h1 = meta.headers[1] || {}, h2 = meta.headers[2] || {};
    for (const [c, t] of Object.entries(h2)) {
      if (String(t).replace(/\s/g, '') === '估驗數量' && colNum(c) > 38) out.push({ q: c, a: colLetter(colNum(c) + 1), label: monthLabel(h1[c]) });
    }
    return out.sort((x, y) => colNum(x.q) - colNum(y.q));
  }

  function analyze(cc, incomeCC) {
    const { meta, rows } = cc; const hdr = meta.hdr_rows;
    const blocks = findBlocks(meta);
    const cats = [], lvl2 = []; let curCat = null, curL2 = null;
    const monthAmt = blocks.map(() => 0); const vendors = new Map(); let edited = 0;
    for (const r of rows) {
      if (r.no <= hdr) continue;
      const b = orig(r, 'B');
      const isCat = typeof b === 'number' && Number.isInteger(b) && r.fx.has('L');
      const isL2 = !isCat && typeof b === 'number' && !Number.isInteger(b) && r.fx.has('L');
      if (isCat) { curCat = { row: r.no, no: b, name: get(r, 'C'), L: num(r.calc.L), O: num(r.calc.O), AJ: num(r.calc.AJ), dO: 0, dAJ: 0 }; cats.push(curCat); curL2 = null; continue; }
      if (isL2) { curL2 = { row: r.no, no: b, cat: curCat && curCat.no, name: get(r, 'C'), L: num(get(r, 'L') !== undefined ? get(r, 'L') : r.calc.L), O: num(r.calc.O), AJ: num(r.calc.AJ), dO: 0 }; if (r.edits.J !== undefined || r.edits.K !== undefined) curL2.L = num(get(r, 'J')) * num(get(r, 'K')); lvl2.push(curL2); continue; }
      const leaf = r.fx.has('O') && ('M' in r.cells || r.fx.has('M')) && ('N' in r.cells || r.fx.has('N'));
      if (!leaf) continue;
      const M0 = num(orig(r, 'M')), N0 = num(orig(r, 'N')), M1 = num(get(r, 'M')), N1 = num(get(r, 'N'));
      let dO = M1 * N1 - M0 * N0, dAJ = 0;
      if (hasEdit(r)) {
        edited++;
        const AJ0 = num(r.calc.AJ);
        if (N1 !== N0 && N0 !== 0) dAJ += AJ0 * (N1 / N0 - 1);
        else if (N1 !== N0) dAJ += 0;
        for (const bl of blocks) if (bl.q in r.edits) dAJ += (num(r.edits[bl.q]) - num(r.cells[bl.q])) * N1;
      }
      if (curCat) { curCat.dO += dO; curCat.dAJ += dAJ; }
      if (curL2) curL2.dO += dO;
      blocks.forEach((bl, i) => {
        let a = num(r.calc[bl.a]);
        if (bl.q in r.edits) a += (num(r.edits[bl.q]) - num(r.cells[bl.q])) * N1;
        if (N1 !== N0 && N0 !== 0 && num(r.cells[bl.q])) a *= (N1 / N0);
        monthAmt[i] += a;
      });
      const v = get(r, 'D');
      if (v) { const o = vendors.get(v) || { name: v, O: 0, AJ: 0, n: 0 }; o.O += M1 * N1; o.AJ += num(r.calc.AJ) + dAJ; o.n++; vendors.set(v, o); }
    }
    cats.forEach(c => { c.O += c.dO; c.AJ += c.dAJ; c.P = c.L - c.O; c.U = c.O - c.AJ; });
    lvl2.forEach(c => { c.O += c.dO; c.P = c.L - c.O; });
    const tot = cats.reduce((a, c) => ({ L: a.L + c.L, O: a.O + c.O, AJ: a.AJ + c.AJ }), { L: 0, O: 0, AJ: 0 });
    tot.P = tot.L - tot.O; tot.U = tot.O - tot.AJ;

    // 月份：成本(估驗) vs 收入(業主估驗款)
    const months = new Map();
    blocks.forEach((bl, i) => { if (Math.abs(monthAmt[i]) > 0.5) { const k = bl.label || bl.q; months.set(k, (months.get(k) || 0) + monthAmt[i]); } });
    const income = new Map();
    if (incomeCC) {
      const h = incomeCC.meta.headers[2] || {}; const sub = incomeCC.rows.find(r => /小\s*計/.test(String(get(r, 'A') || '')));
      if (sub) for (const [c, t] of Object.entries(h)) { const v = num(get(sub, c)); if (v && /^\d{3}\.\d{2}$/.test(String(t))) income.set(String(t), (income.get(String(t)) || 0) + v); }
    }
    const keys = new Set([...months.keys(), ...income.keys()]);
    const key = (s) => { const m = /(\d{3})\.(\d{1,2})/.exec(s); return m ? +m[1] * 100 + +m[2] : 0; };
    const series = [...keys].sort((a, b) => key(a) - key(b)).map(k => ({ m: k, cost: months.get(k) || 0, inc: income.get(k) || 0 }));
    let cc1 = 0, ci = 0; series.forEach(s => { cc1 += s.cost; ci += s.inc; s.cumCost = cc1; s.cumInc = ci; });
    return { cats, lvl2, tot, vendors: [...vendors.values()].sort((a, b) => b.O - a.O), series, edited };
  }

  window.CC = { colLetter, colNum, num, mkRow, get, orig, hasEdit, fmtNum, fmtBig, monthLabel, findBlocks, analyze };
})();
