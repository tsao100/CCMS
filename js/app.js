(function () {
  const { fmtBig, fmtNum, mkRow, get, orig, analyze } = window.CC;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const DEMO = /[?&]demo\b/.test(location.search);
  const api = window.createApi(DEMO);
  const CTRL = '發包控管表', INCOME = '收入';
  const S = { sheets: [], cache: {}, view: 'dash', sheetName: null, grid: null };
  const view = $('#view');

  function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(toast._t); toast._t = setTimeout(() => t.className = '', err ? 5000 : 2200); }
  const spin = (m) => `<div class="spin">${esc(m || '載入中…')}</div>`;

  // ---------- 資料載入 ----------
  async function load(name, force) {
    if (S.cache[name] && !force) return S.cache[name];
    const [meta, rows] = await Promise.all([api.getSheetMeta(name), api.getRows(name)]);
    return (S.cache[name] = { meta, rows: rows.map(mkRow) });
  }
  const ctrlName = () => (S.sheets.find(s => s.name.startsWith(CTRL)) || {}).name;

  // ---------- 登入 ----------
  function showLogin(msg, ok) {
    $('#topbar').hidden = true;
    view.innerHTML = `<form class="login" id="lf"><h1>成本控制管理系統</h1><p>請登入以檢視與維護工程成本資料</p>
      <label for="em">Email</label><input id="em" type="email" autocomplete="username" required>
      <label for="pw">密碼</label><input id="pw" type="password" autocomplete="current-password" minlength="6" required>
      <div class="row"><button class="primary" type="submit">登入</button><button type="button" id="su">註冊新帳號</button></div>
      <div class="msg ${ok ? 'ok' : ''}" id="lm">${esc(msg || '')}</div></form>`;
    const f = $('#lf'); const m = $('#lm');
    f.addEventListener('submit', async (e) => { e.preventDefault(); m.className = 'msg'; m.textContent = '登入中…';
      try { await api.signIn($('#em').value.trim(), $('#pw').value); await start(); } catch (er) { m.textContent = er.message; } });
    $('#su').addEventListener('click', async () => { if (!f.reportValidity()) return; m.className = 'msg'; m.textContent = '註冊中…';
      try { const r = await api.signUp($('#em').value.trim(), $('#pw').value); if (r === 'signed-in') await start(); else { m.className = 'msg ok'; m.textContent = '註冊成功，請至信箱點選驗證連結後再登入。'; } } catch (er) { m.textContent = er.message; } });
  }

  // ---------- 啟動 ----------
  async function start() {
    $('#topbar').hidden = false; $('#demoBadge').hidden = !DEMO;
    $('#whoami').textContent = `${api.user.email}（${({ admin: '管理員', editor: '編輯者', viewer: '檢視者' })[api.role]}）`;
    view.innerHTML = spin();
    try { S.sheets = await api.getSheets(); } catch (e) { S.sheets = []; toast('讀取失敗：' + e.message, true); }
    go(S.view);
  }
  $('#nav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.view); });
  $('#btnLogout').addEventListener('click', async () => { await api.signOut(); S.cache = {}; showLogin(); });
  function go(v) {
    S.view = v; document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    S.grid = null; ({ dash: renderDash, sheet: renderSheet, data: renderData })[v]();
  }

  // ---------- 儀表板 ----------
  async function renderDash() {
    const cn = ctrlName();
    if (!cn) { view.innerHTML = `<div class="empty"><h3>尚無資料</h3><p>請先到「資料管理」載入 Excel 資料（管理員）。</p><button class="primary" onclick="document.querySelector('[data-view=data]').click()">前往資料管理</button></div>`; return; }
    view.innerHTML = spin('計算中…');
    let cc, inc = null;
    try { cc = await load(cn); if (S.sheets.some(s => s.name === INCOME)) inc = await load(INCOME); } catch (e) { view.innerHTML = `<div class="empty">讀取失敗：${esc(e.message)}</div>`; return; }
    const A = analyze(cc, inc), t = A.tot; const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
    const kpi = (l, v, s, cls) => `<div class="kpi"><div class="l">${l}</div><div class="v ${cls || ''}">${v}</div><div class="s">${s || '&nbsp;'}</div></div>`;
    const maxL = Math.max(...A.cats.map(c => Math.max(c.L, c.O)), 1);
    const over = A.lvl2.filter(c => c.P < -1).sort((a, b) => a.P - b.P).slice(0, 12);
    const topV = A.vendors.slice(0, 10), maxV = Math.max(...topV.map(v => v.O), 1);
    view.innerHTML = `<div class="dash">
      ${A.edited ? `<div class="warn">目前有 <b>${A.edited}</b> 筆明細在系統內被修改，下列數字已即時含入調整；匯出 Excel 後由 Excel 重算為準。</div>` : ''}
      <div class="kpis">
        ${kpi('工地預算總額', fmtBig(t.L), 'NT$ ' + fmtNum(Math.round(t.L)))}
        ${kpi('採購發包金額', fmtBig(t.O), `佔預算 ${pct(t.O, t.L)}%`)}
        ${kpi('累計估驗金額', fmtBig(t.AJ), `佔發包 ${pct(t.AJ, t.O)}%`)}
        ${kpi('未計價金額', fmtBig(t.U), '發包 − 累計估驗')}
        ${kpi('預算 − 發包', fmtBig(t.P), t.P < 0 ? '已超出預算' : '尚有餘裕', t.P < 0 ? 'neg' : 'pos')}
      </div>
      <h2>各大項預算執行</h2>
      <div class="card"><div class="legend"><span><b style="background:var(--c1)"></b>預算</span><span><b style="background:var(--c2)"></b>發包</span><span><b style="background:var(--c3)"></b>累計估驗</span></div>
      <table class="t"><thead><tr><th>項次／名稱</th><th>預算</th><th>發包</th><th>累計估驗</th><th>預算−發包</th><th>執行率</th><th style="min-width:140px">比較</th></tr></thead><tbody>
      ${A.cats.map(c => `<tr><td>${esc(c.no)}　${esc(c.name)}</td><td>${fmtNum(Math.round(c.L))}</td><td>${fmtNum(Math.round(c.O))}</td><td>${fmtNum(Math.round(c.AJ))}</td><td class="${c.P < 0 ? 'neg' : ''}">${fmtNum(Math.round(c.P))}</td><td>${c.L ? pct(c.O, c.L) + '%' : '—'}</td>
        <td><div class="bar" title="預算"><i style="width:${c.L / maxL * 100}%;background:var(--c1);opacity:.35"></i></div><div class="bar" style="margin-top:2px" title="發包"><i class="${c.O > c.L ? 'over' : ''}" style="width:${c.O / maxL * 100}%;background:${c.O > c.L ? '' : 'var(--c2)'}"></i></div><div class="bar" style="margin-top:2px" title="累計估驗"><i class="v" style="width:${c.AJ / maxL * 100}%"></i></div></td></tr>`).join('')}
      <tr style="font-weight:700"><td>合計</td><td>${fmtNum(Math.round(t.L))}</td><td>${fmtNum(Math.round(t.O))}</td><td>${fmtNum(Math.round(t.AJ))}</td><td class="${t.P < 0 ? 'neg' : ''}">${fmtNum(Math.round(t.P))}</td><td>${pct(t.O, t.L)}%</td><td></td></tr></tbody></table>
      <div class="note">金額單位：新台幣元。資料來源：「${esc(cn)}」各大項標題列（Excel 內 SUBTOTAL 結果）。</div></div>
      <div class="grid2">
        <div><h2>超預算中項（預算 − 發包 &lt; 0）</h2><div class="card">${over.length ? `<table class="t"><thead><tr><th>項次／名稱</th><th>預算</th><th>發包</th><th>超支</th></tr></thead><tbody>${over.map(c => `<tr><td>${esc(c.no)}　${esc(c.name)}</td><td>${fmtNum(Math.round(c.L))}</td><td>${fmtNum(Math.round(c.O))}</td><td class="neg">${fmtNum(Math.round(c.P))}</td></tr>`).join('')}</tbody></table>` : '<div class="empty" style="padding:24px">沒有超預算項目 ✔</div>'}</div></div>
        <div><h2>發包金額前 10 大廠商</h2><div class="card"><table class="t"><thead><tr><th>廠商</th><th>發包</th><th>累計估驗</th><th style="min-width:90px"></th></tr></thead><tbody>${topV.map(v => `<tr><td>${esc(v.name)}</td><td>${fmtNum(Math.round(v.O))}</td><td>${fmtNum(Math.round(v.AJ))}</td><td><div class="bar"><i style="width:${v.O / maxV * 100}%"></i></div></td></tr>`).join('')}</tbody></table><div class="note">依明細列加總，可能與大項標題列合計略有差異。</div></div></div>
      </div>
      <h2>累計成本（估驗）vs 累計收入（業主估驗款）</h2>
      <div class="card">${chart(A.series)}</div>
    </div>`;
  }

  function chart(series) {
    if (series.length < 2) return '<div class="empty" style="padding:24px">資料不足以繪製趨勢</div>';
    const W = 1000, H = 280, p = { l: 64, r: 16, t: 14, b: 30 };
    const max = Math.max(...series.map(s => Math.max(s.cumCost, s.cumInc)), 1);
    const x = (i) => p.l + i * (W - p.l - p.r) / (series.length - 1), y = (v) => H - p.b - v / max * (H - p.t - p.b);
    const line = (k, col) => `<polyline fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" points="${series.map((s, i) => x(i).toFixed(1) + ',' + y(s[k]).toFixed(1)).join(' ')}"/>`;
    const ticks = [0, .25, .5, .75, 1].map(f => `<line x1="${p.l}" x2="${W - p.r}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="var(--line)"/><text x="${p.l - 8}" y="${y(max * f) + 4}" text-anchor="end">${fmtBig(max * f)}</text>`).join('');
    const step = Math.ceil(series.length / 14);
    const xs = series.map((s, i) => i % step ? '' : `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(s.m.slice(0, 6))}</text>`).join('');
    const last = series[series.length - 1];
    return `<div class="legend"><span><b style="background:var(--c2)"></b>累計成本（估驗）${fmtBig(last.cumCost)}</span><span><b style="background:var(--c1)"></b>累計收入 ${fmtBig(last.cumInc)}</span></div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="累計成本與累計收入趨勢">${ticks}${line('cumInc', 'var(--c1)')}${line('cumCost', 'var(--c2)')}${xs}</svg>
      <div class="note">橫軸為估驗月份（民國年.月）。成本取自「${esc(CTRL)}」各月估驗金額，收入取自「${INCOME}」工作表小計。</div>`;
  }

  // ---------- 工作表 ----------
  async function renderSheet() {
    if (!S.sheets.length) { view.innerHTML = '<div class="empty">尚無資料，請先到「資料管理」載入。</div>'; return; }
    if (!S.sheetName || !S.sheets.some(s => s.name === S.sheetName)) S.sheetName = ctrlName() || S.sheets[0].name;
    view.innerHTML = `<div class="sheetview"><div class="toolbar">
      <select id="shSel" aria-label="工作表">${S.sheets.map(s => `<option ${s.name === S.sheetName ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <input id="shQ" type="search" placeholder="搜尋項目／廠商／編號…" style="min-width:220px">
      <select id="shCat" hidden aria-label="大項"></select>
      <label><input type="checkbox" id="shEd"> 只看已修改</label>
      <label id="shAllL" hidden><input type="checkbox" id="shAll"> 顯示估驗月份欄位</label>
      <span class="sp"></span><button id="shAdd" hidden>＋ 新增列</button></div>
      <div id="gridHost" style="flex:1;min-height:0">${spin()}</div>
      <div class="sbar"><span id="stCount"></span><span>灰底＝公式欄（唯讀）　黃底＝已修改　雙擊儲存格編輯</span></div></div>`;
    $('#shSel').addEventListener('change', (e) => { S.sheetName = e.target.value; renderSheet(); });
    let cc; try { cc = await load(S.sheetName); } catch (e) { $('#gridHost').innerHTML = `<div class="empty">讀取失敗：${esc(e.message)}</div>`; return; }
    const g = S.grid = new window.Grid($('#gridHost'), {
      meta: cc.meta, rows: cc.rows, canEdit: api.canEdit,
      onStats: (n, tot) => { const el = $('#stCount'); if (el) el.textContent = `顯示 ${n.toLocaleString()} / ${tot.toLocaleString()} 列`; },
      onCommit: (r, c, v) => commitEdit(cc, r, c, v), onError: (e) => toast('儲存失敗：' + e.message, true)
    });
    let tmr; $('#shQ').addEventListener('input', (e) => { clearTimeout(tmr); tmr = setTimeout(() => { g.filter.q = e.target.value; g.applyFilter(); }, 180); });
    $('#shEd').addEventListener('change', (e) => { g.filter.onlyEdited = e.target.checked; g.applyFilter(); });
    if (cc.meta.max_col > 60) { $('#shAllL').hidden = false; $('#shAll').addEventListener('change', (e) => { g.showAll = e.target.checked; g.setup(); }); }
    // 大項快速跳轉
    if (S.sheetName.startsWith(CTRL)) {
      const heads = cc.rows.filter(r => r.no > cc.meta.hdr_rows && typeof orig(r, 'B') === 'number' && Number.isInteger(orig(r, 'B')) && r.fx.has('L'));
      const sel = $('#shCat'); sel.hidden = false;
      sel.innerHTML = '<option value="">全部大項</option>' + heads.map((h, i) => `<option value="${i}">${orig(h, 'B')}　${esc(get(h, 'C'))}</option>`).join('');
      sel.addEventListener('change', () => { const i = sel.value; if (i === '') g.filter.cat = null; else { const h = heads[+i], nx = heads[+i + 1]; g.filter.cat = { from: h.no, to: nx ? nx.no : Infinity }; } g.applyFilter(); g.wrap.scrollTop = 0; });
    }
    if (api.canEdit) { const b = $('#shAdd'); b.hidden = false; b.addEventListener('click', async () => {
      const mx = Math.max(cc.meta.last_row, ...cc.rows.map(r => r.no)) + 1;
      if (!confirm(`新增列將附加於工作表最後（第 ${mx} 列）。\n注意：若位於公式範圍之外，不會被 Excel 的小計公式納入。繼續？`)) return;
      try { await api.insertRow({ sheet: cc.meta.name, row_no: mx, cells: {}, calc: {}, fx: '', edits: {}, is_new: true }); } catch (e) { return toast('新增失敗：' + e.message, true); }
      const nr = mkRow({ row_no: mx, is_new: true }); cc.rows.push(nr); g.filter = { q: '', cat: null, onlyEdited: false }; g.applyFilter(); g.wrap.scrollTop = g.wrap.scrollHeight; toast('已新增第 ' + mx + ' 列'); }); }
  }

  async function commitEdit(cc, r, c, v) {
    const o = c in r.cells ? r.cells[c] : undefined; const old = get(r, c);
    const edits = Object.assign({}, r.edits);
    const same = (o === undefined || o === null) ? (v === null) : (o === v);
    if (same && !r.isNew) delete edits[c]; else edits[c] = v;
    if (old === v || (old == null && v == null)) return;
    await api.saveEdits(cc.meta.name, r.no, edits);
    r.edits = edits;
    api.audit([{ sheet: cc.meta.name, row_no: r.no, col: c, old_value: old === undefined ? null : old, new_value: v }]).catch(() => {});
    toast('已儲存');
  }

  // ---------- 資料管理 ----------
  async function renderData() {
    const admin = api.isAdmin;
    view.innerHTML = `<div class="data">
      <section class="card"><h3>匯出 Excel（與原檔相同格式）</h3>
        <p>以原始 Excel 為底，只把系統內修改過的儲存格寫回；樣式、公式、欄寬、合併儲存格、註解全部維持原樣。開啟後 Excel 會自動重新計算所有公式。</p>
        <div class="actions"><button class="primary" id="bExport">產生並下載 Excel</button><input type="file" id="fTpl" accept=".xlsx" hidden><button id="bTplLocal" class="ghost">改用本機檔案當範本…</button></div>
        <div class="prog" id="pExp" hidden><i></i></div><div class="log" id="lExp"></div></section>
      ${admin ? `<section class="card"><h3>上傳範本與載入初始資料（管理員）</h3>
        <p>先上傳原始 Excel 作為匯出範本，再載入內建資料（由同一份 Excel 抽取，僅需執行一次）。重新載入不會清除既有的修改紀錄。</p>
        <div class="actions"><input type="file" id="fUp" accept=".xlsx"><button id="bUp">上傳範本</button><button id="bSeed" class="primary">載入初始資料</button><button id="bClear">清除所有修改（還原成原檔）</button></div>
        <div class="prog" id="pSeed" hidden><i></i></div><div class="log" id="lSeed"></div></section>
      <section class="card"><h3>使用者權限（管理員）</h3><p>第一位註冊者自動為管理員；其餘預設「檢視者」，需在此改為「編輯者」才能修改資料。</p><div id="users">${spin()}</div></section>` : ''}
      <section class="card"><h3>異動紀錄（最近 200 筆）</h3><div id="audit">${spin()}</div></section></div>`;
    $('#bExport').addEventListener('click', doExport);
    $('#bTplLocal').addEventListener('click', () => $('#fTpl').click());
    $('#fTpl').addEventListener('change', (e) => e.target.files[0] && doExport(e.target.files[0]));
    if (admin) {
      $('#bUp').addEventListener('click', async () => { const f = $('#fUp').files[0]; if (!f) return toast('請先選擇 .xlsx 檔', true); const lg = $('#lSeed'); lg.textContent = '上傳中（檔案較大，請稍候）…'; try { await api.uploadTemplate(f); lg.textContent = '範本已上傳 ✔'; toast('範本已上傳'); } catch (e) { lg.textContent = e.message; toast(e.message, true); } });
      $('#bSeed').addEventListener('click', doSeed);
      $('#bClear').addEventListener('click', async () => { if (!confirm('確定清除「所有工作表」的修改並還原成原始 Excel 內容？此動作無法復原。')) return; try { for (const s of S.sheets) await api.clearAllEdits(s.name); S.cache = {}; toast('已清除所有修改'); } catch (e) { toast(e.message, true); } });
      api.getProfiles().then(ps => { $('#users').innerHTML = `<table class="t"><thead><tr><th>Email</th><th>角色</th></tr></thead><tbody>${ps.map(p => `<tr><td>${esc(p.email)}</td><td><select data-id="${p.id}">${['admin', 'editor', 'viewer'].map(r => `<option value="${r}" ${r === p.role ? 'selected' : ''}>${({ admin: '管理員', editor: '編輯者', viewer: '檢視者' })[r]}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>`;
        $('#users').addEventListener('change', async (e) => { const s = e.target.closest('select'); if (!s) return; try { await api.setRole(s.dataset.id, s.value); toast('已更新角色'); } catch (er) { toast(er.message, true); } }); }).catch(e => { $('#users').textContent = e.message; });
    }
    api.getAudit().then(a => { $('#audit').innerHTML = a.length ? `<table class="t"><thead><tr><th>時間</th><th>使用者</th><th>工作表／儲存格</th><th>舊值</th><th>新值</th></tr></thead><tbody>${a.map(x => `<tr><td>${new Date(x.at).toLocaleString('zh-TW', { hour12: false })}</td><td>${esc(x.user_email)}</td><td style="text-align:left">${esc(x.sheet)} ${esc(x.col)}${x.row_no}</td><td>${esc(x.old_value == null ? '' : JSON.stringify(x.old_value).slice(0, 40))}</td><td>${esc(x.new_value == null ? '' : JSON.stringify(x.new_value).slice(0, 40))}</td></tr>`).join('')}</tbody></table>` : '<div class="note">尚無異動紀錄</div>'; }).catch(e => { $('#audit').textContent = e.message; });
  }

  async function doSeed() {
    const bar = $('#pSeed'), fill = bar.firstElementChild, lg = $('#lSeed'); bar.hidden = false; const log = (m) => { lg.textContent += m + '\n'; lg.scrollTop = 1e9; }; lg.textContent = '';
    $('#bSeed').disabled = true;
    try {
      const man = await (await fetch('data/seed/manifest.json')).json(); const total = man.reduce((a, m) => a + m.rows, 0); let done = 0;
      for (const m of man) {
        const d = await (await fetch('data/seed/' + m.file)).json();
        await api.upsertSheet({ name: d.sheet, idx: d.idx, hdr_rows: d.hdr_rows, max_col: d.max_col, last_row: d.last_row, headers: d.headers, merges: d.merges, widths: d.widths, freeze: d.freeze });
        for (let i = 0; i < d.rows.length; i += 100) {
          const chunk = d.rows.slice(i, i + 100).map(r => ({ sheet: d.sheet, row_no: r[0], cells: r[1], calc: r[2], fx: r[3] }));
          await api.upsertRows(chunk); done += chunk.length; fill.style.width = (done / total * 100).toFixed(1) + '%';
        }
        log(`✔ ${d.sheet}（${d.rows.length} 列）`);
      }
      log('完成。'); S.cache = {}; S.sheets = await api.getSheets(); toast('初始資料載入完成');
    } catch (e) { log('✖ ' + e.message); toast(e.message, true); }
    $('#bSeed').disabled = false;
  }

  async function doExport(local) {
    const bar = $('#pExp'), fill = bar.firstElementChild, lg = $('#lExp'); bar.hidden = false; fill.style.width = '5%'; lg.textContent = ''; const log = (m) => { lg.textContent += m + '\n'; };
    $('#bExport').disabled = true;
    try {
      let buf = local instanceof File ? await local.arrayBuffer() : await api.downloadTemplate();
      if (!buf) { log('找不到雲端範本，請由管理員上傳，或改用本機檔案當範本。'); throw new Error('沒有範本檔'); }
      fill.style.width = '25%'; log('讀取各工作表修改…');
      const by = {}; let n = 0;
      for (const s of S.sheets) { const e = await api.getEdited(s.name); if (e.length) { by[s.name] = e; n += e.reduce((a, r) => a + Object.keys(r.edits).length, 0); } }
      log(`共 ${n} 個儲存格修改，寫入中…`); fill.style.width = '55%';
      const res = await window.XlsxExport.build(window.JSZip, buf, by); fill.style.width = '95%';
      res.report.forEach(r => log(r.skipped ? `⚠ ${r.sheet}：${r.skipped}` : `✔ ${r.sheet}：${r.cells} 格`));
      const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = `成本控制_匯出_${stamp}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      fill.style.width = '100%'; log('已下載。'); toast('Excel 已匯出');
    } catch (e) { log('✖ ' + e.message); toast(e.message, true); }
    $('#bExport').disabled = false;
  }

  // ---------- boot ----------
  (async () => { if (await api.restore()) start(); else showLogin(); })();
  window.__app = { S, api };
})();
