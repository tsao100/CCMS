// 精簡 Supabase REST 用戶端（Auth / PostgREST / Storage），無外部相依。
// 另含 demo 模式：直接讀 data/seed，編輯存於 localStorage，供離線展示與測試。
(function () {
  const C = window.APP_CONFIG;
  const LS = 'cc_session';
  const safe = (f) => { try { return f(); } catch (e) { return null; } };

  class SupaApi {
    constructor() { this.mode = 'supabase'; this.session = safe(() => JSON.parse(localStorage.getItem(LS))); this.profile = null; }
    get user() { return this.session && this.session.user; }
    _hdr(extra) {
      const h = { apikey: C.SUPABASE_KEY, 'Content-Type': 'application/json' };
      h.Authorization = 'Bearer ' + (this.session ? this.session.access_token : C.SUPABASE_KEY);
      return Object.assign(h, extra || {});
    }
    _save(s) { this.session = s; safe(() => s ? localStorage.setItem(LS, JSON.stringify(s)) : localStorage.removeItem(LS)); }
    async _auth(path, body) {
      const r = await fetch(C.SUPABASE_URL + '/auth/v1/' + path, { method: 'POST', headers: { apikey: C.SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error_description || j.msg || j.message || '登入失敗');
      return j;
    }
    async signIn(email, password) { this._save(await this._auth('token?grant_type=password', { email, password })); await this.loadProfile(); }
    async signUp(email, password) {
      const j = await this._auth('signup', { email, password });
      if (j.access_token) { this._save(j); await this.loadProfile(); return 'signed-in'; }
      return 'confirm-email';
    }
    async signOut() { this._save(null); this.profile = null; }
    async restore() {
      if (!this.session) return false;
      try {
        const exp = (this.session.expires_at || 0) * 1000;
        if (exp && exp - Date.now() < 60000) this._save(await this._auth('token?grant_type=refresh_token', { refresh_token: this.session.refresh_token }));
        await this.loadProfile(); return true;
      } catch (e) { this._save(null); return false; }
    }
    async loadProfile() {
      const r = await this.rest('profiles?id=eq.' + this.user.id + '&select=*');
      this.profile = r[0] || { role: 'viewer', email: this.user.email };
    }
    get role() { return (this.profile && this.profile.role) || 'viewer'; }
    get canEdit() { return this.role === 'admin' || this.role === 'editor'; }
    get isAdmin() { return this.role === 'admin'; }
    async rest(path, opt = {}) {
      const exp = this.session && (this.session.expires_at || 0) * 1000;
      if (exp && exp - Date.now() < 30000) { try { this._save(await this._auth('token?grant_type=refresh_token', { refresh_token: this.session.refresh_token })); } catch (e) {} }
      const r = await fetch(C.SUPABASE_URL + '/rest/v1/' + path, { method: opt.method || 'GET', headers: this._hdr(opt.headers), body: opt.body ? JSON.stringify(opt.body) : undefined });
      if (!r.ok) { let m = await r.text(); try { m = JSON.parse(m).message || m; } catch (e) {} throw new Error(m); }
      const t = await r.text(); return t ? JSON.parse(t) : null;
    }
    getSheets() { return this.rest('sheets?select=name,idx,hdr_rows,max_col,last_row&order=idx'); }
    async getSheetMeta(name) { return (await this.rest('sheets?name=eq.' + encodeURIComponent(name) + '&select=*'))[0]; }
    async getRows(sheet, onProgress) {
      const out = []; const step = 1000;
      for (let off = 0; ; off += step) {
        const part = await this.rest(`sheet_rows?sheet=eq.${encodeURIComponent(sheet)}&select=row_no,cells,calc,fx,edits,is_new&order=row_no&limit=${step}&offset=${off}`);
        out.push(...part); if (onProgress) onProgress(out.length);
        if (part.length < step) break;
      }
      return out;
    }
    getEdited(sheet) { return this.rest(`sheet_rows?sheet=eq.${encodeURIComponent(sheet)}&edits=neq.%7B%7D&select=row_no,edits,is_new&order=row_no&limit=5000`); }
    upsertSheet(meta) { return this.rest('sheets?on_conflict=name', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: [meta] }); }
    upsertRows(rows) { return this.rest('sheet_rows?on_conflict=sheet,row_no', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: rows }); }
    saveEdits(sheet, row_no, edits) {
      return this.rest(`sheet_rows?sheet=eq.${encodeURIComponent(sheet)}&row_no=eq.${row_no}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { edits, updated_at: new Date().toISOString(), updated_by: this.user.id } });
    }
    insertRow(row) { return this.rest('sheet_rows', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: [row] }); }
    clearAllEdits(sheet) { return this.rest(`sheet_rows?sheet=eq.${encodeURIComponent(sheet)}&edits=neq.%7B%7D`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { edits: {} } }); }
    audit(entries) { if (!entries.length) return Promise.resolve(); const e = this.user.email; return this.rest('audit_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: entries.map(x => Object.assign({ user_email: e }, x)) }); }
    getAudit(n = 200) { return this.rest('audit_log?select=*&order=at.desc&limit=' + n); }
    getProfiles() { return this.rest('profiles?select=*&order=created_at'); }
    setRole(id, role) { return this.rest('profiles?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { role } }); }
    async uploadTemplate(file) {
      const r = await fetch(`${C.SUPABASE_URL}/storage/v1/object/${C.TEMPLATE_BUCKET}/${C.TEMPLATE_PATH}`, { method: 'POST', headers: Object.assign(this._hdr(), { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' }), body: file });
      if (!r.ok) throw new Error('範本上傳失敗：' + (await r.text()));
    }
    async downloadTemplate() {
      const r = await fetch(`${C.SUPABASE_URL}/storage/v1/object/authenticated/${C.TEMPLATE_BUCKET}/${C.TEMPLATE_PATH}`, { headers: this._hdr() });
      if (!r.ok) return null; return r.arrayBuffer();
    }
  }

  // ---------- Demo（無後端）----------
  class DemoApi extends SupaApi {
    constructor() { super(); this.mode = 'demo'; this.session = { user: { id: 'demo', email: 'demo@local' } }; this.profile = { role: 'admin', email: 'demo@local' }; this.store = {}; this.log = []; this.man = null; }
    async restore() { return true; }
    async signOut() {}
    async _man() { if (!this.man) this.man = await (await fetch('data/seed/manifest.json')).json(); return this.man; }
    async _d(name) {
      const x = (await this._man()).find(y => y.sheet === name);
      if (!this.store[name]) {
        const d = await (await fetch('data/seed/' + x.file)).json();
        const e = safe(() => JSON.parse(localStorage.getItem('cc_demo_' + name))) || {};
        d.rows.forEach(r => { r[4] = e[r[0]] || {}; });
        this.store[name] = d;
      }
      return this.store[name];
    }
    async getSheets() { return (await this._man()).map(x => ({ name: x.sheet, idx: x.idx, hdr_rows: x.hdr_rows, max_col: x.max_col, last_row: x.last_row })); }
    async getSheetMeta(name) { const d = await this._d(name); return { name, hdr_rows: d.hdr_rows, max_col: d.max_col, last_row: d.last_row, headers: d.headers, merges: d.merges, widths: d.widths, freeze: d.freeze }; }
    async getRows(sheet) { const d = await this._d(sheet); return d.rows.map(r => ({ row_no: r[0], cells: r[1], calc: r[2], fx: r[3], edits: r[4] || {}, is_new: false })); }
    async saveEdits(sheet, row_no, edits) {
      const d = await this._d(sheet); const e = safe(() => JSON.parse(localStorage.getItem('cc_demo_' + sheet))) || {};
      if (Object.keys(edits).length) e[row_no] = edits; else delete e[row_no];
      safe(() => localStorage.setItem('cc_demo_' + sheet, JSON.stringify(e)));
      const r = d.rows.find(x => x[0] === row_no); if (r) r[4] = edits;
    }
    async getEdited(sheet) { const d = await this._d(sheet); return d.rows.filter(r => Object.keys(r[4] || {}).length).map(r => ({ row_no: r[0], edits: r[4], is_new: false })); }
    async insertRow() {}
    async audit(e) { this.log.push(...e.map(x => Object.assign({ at: new Date().toISOString(), user_email: 'demo@local' }, x))); }
    async getAudit() { return this.log.slice().reverse(); }
    async getProfiles() { return [{ id: 'demo', email: 'demo@local', role: 'admin' }]; }
    async clearAllEdits(sheet) { safe(() => localStorage.removeItem('cc_demo_' + sheet)); const d = await this._d(sheet); d.rows.forEach(r => r[4] = {}); }
    async uploadTemplate() { throw new Error('Demo 模式不支援上傳'); }
    async downloadTemplate() { return null; }
  }

  window.createApi = (demo) => demo ? new DemoApi() : new SupaApi();
})();
