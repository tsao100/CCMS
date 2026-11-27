// 直接修補原始 .xlsx 的 XML 以寫回編輯值：樣式、公式、欄寬、合併、註解、條件式格式 100% 保留。
// 用法：const blob = await XlsxExport.build(JSZip, templateArrayBuffer, { 工作表名: [{row_no, edits, is_new}] })
(function (root) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colNum = (c) => { let n = 0; for (const ch of c) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  function cellXml(ref, style, val) {
    const s = style ? ` s="${style}"` : '';
    if (val === null || val === '' || val === undefined) return `<c r="${ref}"${s}/>`;
    if (typeof val === 'number') return `<c r="${ref}"${s}><v>${val}</v></c>`;
    if (typeof val === 'boolean') return `<c r="${ref}"${s} t="b"><v>${val ? 1 : 0}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(val)}</t></is></c>`;
  }

  // 於單列 XML（含 <row ...>…</row>）中設定一個儲存格
  function setCell(rowXml, ref, col, val) {
    const selfClosing = /\/>\s*$/.test(rowXml.slice(0, rowXml.indexOf('>') + 1)) && !rowXml.includes('</row>');
    if (selfClosing) {
      const open = rowXml.replace(/\/>\s*$/, '>');
      return open + cellXml(ref, '', val) + '</row>';
    }
    const re = /<c r="([A-Z]+)\d+"([^>]*?)(\/>|>[\s\S]*?<\/c>)/g;
    let m, last = -1, insertAt = -1;
    const target = colNum(col);
    while ((m = re.exec(rowXml))) {
      const c = colNum(m[1]);
      if (c === target) {
        const sm = /\ss="(\d+)"/.exec(m[2]);
        return rowXml.slice(0, m.index) + cellXml(ref, sm ? sm[1] : '', val) + rowXml.slice(m.index + m[0].length);
      }
      if (c > target && insertAt < 0) insertAt = m.index;
      last = m.index + m[0].length;
    }
    const ins = cellXml(ref, '', val);
    if (insertAt >= 0) return rowXml.slice(0, insertAt) + ins + rowXml.slice(insertAt);
    const end = rowXml.lastIndexOf('</row>');
    return rowXml.slice(0, end) + ins + rowXml.slice(end);
  }

  function findRow(xml, n) {
    const key = `<row r="${n}"`;
    let i = xml.indexOf(key);
    while (i >= 0 && !/[\s>\/]/.test(xml[i + key.length])) i = xml.indexOf(key, i + 1);
    if (i < 0) return null;
    const gt = xml.indexOf('>', i);
    if (xml[gt - 1] === '/') return { start: i, end: gt + 1 };
    const e = xml.indexOf('</row>', gt) + 6;
    return { start: i, end: e };
  }

  function patchSheet(xml, rows) {
    let maxRow = 0;
    for (const r of rows) {
      const edits = r.edits || {};
      const cols = Object.keys(edits);
      if (!cols.length) continue;
      maxRow = Math.max(maxRow, r.row_no);
      let pos = findRow(xml, r.row_no);
      if (!pos) {
        // 新列：附加於 sheetData 結尾（僅支援 row_no > 現有最後一列）
        const end = xml.lastIndexOf('</sheetData>');
        xml = xml.slice(0, end) + `<row r="${r.row_no}"></row>` + xml.slice(end);
        pos = findRow(xml, r.row_no);
      }
      let rx = xml.slice(pos.start, pos.end);
      for (const c of cols) rx = setCell(rx, c + r.row_no, c, edits[c]);
      xml = xml.slice(0, pos.start) + rx + xml.slice(pos.end);
    }
    if (maxRow) xml = xml.replace(/<dimension ref="([A-Z]+\d+):([A-Z]+)(\d+)"/, (m, a, b, n) => +n < maxRow ? `<dimension ref="${a}:${b}${maxRow}"` : m);
    return xml;
  }

  async function build(JSZip, buf, bySheet) {
    const zip = await JSZip.loadAsync(buf);
    const wbXml = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const relMap = {};
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0]), t = /\bTarget="([^"]+)"/.exec(m[0]);
      if (id && t) relMap[id[1]] = t[1].replace(/^\/?(xl\/)?/, 'xl/');
    }
    const sheetPath = {};
    for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
      const n = /\bname="([^"]*)"/.exec(m[0]), id = /\br:id="([^"]+)"/.exec(m[0]);
      if (n && id) sheetPath[decode(n[1])] = relMap[id[1]];
    }
    const report = [];
    for (const [name, rows] of Object.entries(bySheet)) {
      const p = sheetPath[name];
      if (!p || !zip.file(p)) { report.push({ sheet: name, skipped: '範本中找不到此工作表' }); continue; }
      const n = rows.reduce((a, r) => a + Object.keys(r.edits || {}).length, 0);
      if (!n) continue;
      const xml = await zip.file(p).async('string');
      zip.file(p, patchSheet(xml, rows));
      report.push({ sheet: name, cells: n });
    }
    // 要求 Excel 開啟時完整重算（公式快取值才會更新）
    let wb2 = wbXml;
    if (/<calcPr\b/.test(wb2)) wb2 = wb2.replace(/<calcPr\b([^>]*?)(\/?)>/, (m, a, s) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${s}>`);
    else wb2 = wb2.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    zip.file('xl/workbook.xml', wb2);
    const out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 3 } });
    return { data: out, report };
  }

  const api = { build, patchSheet, setCell };
  if (typeof module !== 'undefined') module.exports = api; else root.XlsxExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
