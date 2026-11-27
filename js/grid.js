// 虛擬捲動試算表檢視/編輯器
(function () {
  const { colLetter, colNum, get, orig, fmtNum } = window.CC;
  const RAWHDR = /項次|日期|編號|電話|傳真|統一|估\/?驗\/?單|行動|期限|月份/;
  const ROW_H = 26, OVER = 12;

  class Grid {
    constructor(host, opts) {
      this.host = host; this.o = opts; // {meta, rows, canEdit, onCommit(row,col,val), onAddRow}
      this.meta = opts.meta; this.rows = opts.rows; this.canEdit = opts.canEdit;
      this.filter = { q: '', cat: null, onlyEdited: false };
      this.showAll = false; this.build();
    }
    isBig() { return this.meta.max_col > 60; }
    visibleCols() {
      const max = this.isBig() && !this.showAll ? Math.min(38, this.meta.max_col) : this.meta.max_col;
      const cols = []; for (let i = 1; i <= max; i++) cols.push(colLetter(i)); return cols;
    }
    rawCol(c) { const h = this.meta.headers; const t = [1, 2, 3].map(r => (h[r] && h[r][c]) || '').join(''); return RAWHDR.test(String(t).replace(/\n/g, '')); }
    width(c) {
      const w = this.meta.widths && this.meta.widths[c];
      const min = this.rawCol(c) || c === 'B' ? 84 : 62;
      return Math.max(min, Math.min(320, Math.round(w ? w * 7 + 6 : 84)));
    }
    build() {
      this.host.innerHTML = '<div class="gridwrap"><table class="g"><colgroup></colgroup><thead></thead><tbody></tbody></table></div>';
      this.wrap = this.host.querySelector('.gridwrap'); this.table = this.wrap.querySelector('table');
      this.tbody = this.table.tBodies[0];
      this.wrap.addEventListener('scroll', () => this.paint(), { passive: true });
      this.tbody.addEventListener('dblclick', (e) => { const td = e.target.closest('td'); if (td) this.startEdit(td); });
      this.tbody.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'TD') this.startEdit(e.target); });
      this.setup();
    }
    setup() {
      this.cols = this.visibleCols();
      this.stick = this.cols.filter(c => c === 'B' || c === 'C').length ? this.cols.filter(c => c === 'B' || c === 'C') : [this.cols[0]];
      if (this.cols.length < 4) this.stick = [];
      this.left = {}; let x = 0;
      for (const c of this.stick) { this.left[c] = x; x += this.width(c); }
      this.table.style.width = this.cols.reduce((a, c) => a + this.width(c), 0) + 'px';
      this.table.querySelector('colgroup').innerHTML = this.cols.map(c => `<col style="width:${this.width(c)}px">`).join('');
      this.renderHead(); this.applyFilter();
    }
    renderHead() {
      const hr = this.meta.hdr_rows, H = this.meta.headers; const merges = (this.meta.merges || []).map(m => { const a = /([A-Z]+)(\d+):([A-Z]+)(\d+)/.exec(m); return a && { c1: colNum(a[1]), r1: +a[2], c2: colNum(a[3]), r2: +a[4] }; }).filter(Boolean);
      const vis = new Set(this.cols.map(colNum)); const skip = new Set(); let html = '';
      for (let r = 1; r <= hr; r++) {
        html += '<tr>';
        for (const c of this.cols) {
          const n = colNum(c);
          if (skip.has(r + ':' + n)) continue;
          const m = merges.find(m => m.r1 === r && m.c1 === n);
          let span = '', cs = 1, rs = 1;
          if (m) { cs = 0; for (let k = m.c1; k <= m.c2; k++) if (vis.has(k)) cs++; rs = Math.min(m.r2, hr) - r + 1; for (let rr = r; rr < r + rs; rr++) for (let k = m.c1; k <= m.c2; k++) if (!(rr === r && k === n)) skip.add(rr + ':' + k); if (cs > 1) span += ` colspan="${cs}"`; if (rs > 1) span += ` rowspan="${rs}"`; }
          const t = (H[r] && H[r][c] != null) ? String(H[r][c]).replace(/\n/g, ' ') : '';
          const stk = this.left[c] !== undefined ? ` stk${c === this.stick[this.stick.length - 1] ? ' last' : ''}" style="top:${(r - 1) * 30}px;left:${this.left[c]}px` : `" style="top:${(r - 1) * 30}px`;
          html += `<th class="${stk}"${span}>${t.replace(/</g, '&lt;') || '&nbsp;'}</th>`;
        }
        html += '</tr>';
      }
      this.table.tHead.innerHTML = html;
      this.table.querySelectorAll('thead th').forEach(th => { th.style.height = '30px'; });
      this.headH = hr * 30;
    }
    // ---- 篩選 ----
    applyFilter() {
      const hr = this.meta.hdr_rows, { q, cat, onlyEdited } = this.filter; const ql = q.trim().toLowerCase();
      let list = this.rows.filter(r => r.no > hr);
      if (cat) list = list.filter(r => r.no >= cat.from && r.no < cat.to);
      if (onlyEdited) list = list.filter(r => Object.keys(r.edits).length || r.isNew);
      if (ql) list = list.filter(r => { for (const c of ['A', 'B', 'C', 'D', 'E', 'F', 'R', 'AA']) { const v = get(r, c); if (v != null && String(v).toLowerCase().includes(ql)) return true; } if (this.meta.max_col <= 60) for (const k in r.cells) if (String(r.cells[k]).toLowerCase().includes(ql)) return true; return false; });
      this.view = list; this.paint(true);
    }
    scrollToRow(no) { const i = this.view.findIndex(r => r.no >= no); if (i >= 0) this.wrap.scrollTop = i * ROW_H; }
    // ---- 繪製 ----
    paint(force) {
      const top = this.wrap.scrollTop, h = this.wrap.clientHeight || 600;
      const first = Math.max(0, Math.floor(top / ROW_H) - OVER), last = Math.min(this.view.length, Math.ceil((top + h) / ROW_H) + OVER);
      if (!force && this._r && this._r[0] === first && this._r[1] === last) return; this._r = [first, last];
      const nc = this.cols.length; let html = '';
      if (first > 0) html += `<tr style="height:${first * ROW_H}px"><td colspan="${nc}" style="padding:0;border:0"></td></tr>`;
      for (let i = first; i < last; i++) html += this.rowHtml(this.view[i]);
      if (last < this.view.length) html += `<tr style="height:${(this.view.length - last) * ROW_H}px"><td colspan="${nc}" style="padding:0;border:0"></td></tr>`;
      this.tbody.innerHTML = html;
      if (this.o.onStats) this.o.onStats(this.view.length, this.rows.length - this.meta.hdr_rows);
    }
    cellHtml(r, c, extraCls) {
      let v = get(r, c);
      // 即時重算：發包金額 O = 數量 M × 單價 N（僅在該列被修改時）
      if (c === 'O' && r.fx.has('O') && ('M' in r.edits || 'N' in r.edits)) v = (typeof get(r, 'M') === 'number' ? get(r, 'M') : 0) * (typeof get(r, 'N') === 'number' ? get(r, 'N') : 0);
      const isF = r.fx.has(c) && !(c in r.edits), isE = c in r.edits;
      const raw = this.rawCol(c); let txt = '', cls = '';
      if (typeof v === 'number') { txt = raw ? String(v) : fmtNum(v); cls = raw ? '' : 'num'; if (v < 0) cls += ' neg'; } else if (v != null) txt = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      if (isF) cls += ' f'; if (isE) cls += ' e'; if (this.canEdit && !r.fx.has(c)) cls += ' editable';
      if (this.left[c] !== undefined) cls += ' stk' + (c === this.stick[this.stick.length - 1] ? ' last' : '');
      const st = this.left[c] !== undefined ? ` style="left:${this.left[c]}px"` : '';
      const title = isF ? ' title="公式欄位：請於 Excel 內計算"' : '';
      return `<td class="${cls}" data-c="${c}"${st}${title} tabindex="-1">${txt}</td>`;
    }
    rowHtml(r) {
      const b = orig(r, 'B'); const hl = typeof b === 'number' && Number.isInteger(b) && r.fx.has('L');
      let html = `<tr data-r="${r.no}"${hl ? ' class="hl"' : ''}>`;
      for (const c of this.cols) html += this.cellHtml(r, c);
      return html + '</tr>';
    }
    // ---- 編輯 ----
    startEdit(td) {
      if (!this.canEdit || td.querySelector('input')) return;
      const c = td.dataset.c, tr = td.parentElement, r = this.rows.find(x => x.no === +tr.dataset.r);
      if (!r || r.fx.has(c)) return;
      const cur = get(r, c); const inp = document.createElement('input'); inp.value = cur == null ? '' : cur; td.textContent = ''; td.appendChild(inp); inp.focus(); inp.select();
      let done = false;
      const finish = async (commit) => {
        if (done) return; done = true; const val = inp.value;
        if (commit) { const p = val.trim() === '' ? null : (/^-?\d+(\.\d+)?$/.test(val.trim()) ? +val.trim() : val); try { await this.o.onCommit(r, c, p); } catch (e) { this.o.onError && this.o.onError(e); } }
        this.paint(true);
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
      inp.addEventListener('blur', () => finish(true));
    }
    refreshRow(no) { this.paint(true); }
  }
  window.Grid = Grid;
})();
