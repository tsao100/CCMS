#!/usr/bin/env python3
"""Extract an Excel workbook into compact JSON seed files for the cost-control app.
usage: python3 -I tools/extract.py source.xlsx data/seed
Per sheet: input cells ('v'), cached formula results ('c'), formula column list ('f'), headers, merges."""
import sys, json, os, datetime, openpyxl
from openpyxl.utils import get_column_letter as L

src, out = sys.argv[1], sys.argv[2]
HDR = {'薪資': 1}          # header row count per sheet (default 2)
wf = openpyxl.load_workbook(src, read_only=True)
wv = openpyxl.load_workbook(src, read_only=True, data_only=True)
wm = openpyxl.load_workbook(src)   # for merged ranges only (fast enough w/ read of metadata)
os.makedirs(out, exist_ok=True)

def norm(v):
    if isinstance(v, (datetime.datetime, datetime.date)): return v.isoformat()
    if isinstance(v, float):
        if v != v: return None
        r = round(v, 6)
        return int(r) if r == int(r) and abs(r) < 1e15 else r
    if isinstance(v, bool): return v
    return v

manifest = []
for idx, (a, b) in enumerate(zip(wf, wv)):
    name = a.title; hdr = HDR.get(name, 2)
    rows = []; headers = {}; maxc = 0; last = 0
    for ri, (ra, rb) in enumerate(zip(a.iter_rows(max_row=4000, max_col=450), b.iter_rows(max_row=4000, max_col=450)), 1):
        v = {}; c = {}; f = []
        for ca, cb in zip(ra, rb):
            if ca.value is None and cb.value is None: continue
            col = L(ca.column)
            isf = isinstance(ca.value, str) and ca.value.startswith('=')
            if isf:
                f.append(col)
                x = norm(cb.value)
                if x not in (None, 0, ''): c[col] = x
            else:
                x = norm(ca.value)
                if x is not None and x != '': v[col] = x
            maxc = max(maxc, ca.column)
        if not (v or c or f): continue
        last = ri
        if ri <= hdr:
            headers[ri] = {**v, **c}
        rows.append([ri, v, c, ','.join(f)])
    merges = [str(m) for m in wm[name].merged_cells.ranges if m.min_row <= hdr]
    freeze = wm[name].freeze_panes
    widths = {k: round(d.width, 1) for k, d in wm[name].column_dimensions.items() if d.width}
    data = dict(sheet=name, idx=idx, hdr_rows=hdr, max_col=maxc, last_row=last,
                headers=headers, merges=merges, freeze=freeze, widths=widths, rows=rows)
    fn = f'{idx:02d}.json'
    with open(os.path.join(out, fn), 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    manifest.append(dict(idx=idx, sheet=name, file=fn, rows=len(rows), last_row=last, max_col=maxc, hdr_rows=hdr))
    print(name, len(rows), os.path.getsize(os.path.join(out, fn)) // 1024, 'KB')
json.dump(manifest, open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
