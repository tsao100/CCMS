# 成本控制管理系統

以 **GitHub Pages（純前端）＋ Supabase（資料庫／登入／檔案）** 建置，資料來源為《10810 發包控管》Excel，
並可**匯出與原檔格式完全相同的 Excel**。

## 功能
| 頁面 | 說明 |
|---|---|
| 儀表板 | 預算／發包／累計估驗／未計價 KPI、14 個大項執行率、超預算中項、前 10 大廠商、累計成本 vs 累計收入趨勢 |
| 工作表 | 16 個工作表皆可檢視；非公式欄可雙擊編輯（黃底＝已修改）；搜尋、大項跳轉、只看已修改、新增列 |
| 資料管理 | 匯出 Excel、上傳範本／載入初始資料、清除修改、使用者角色、異動紀錄 |

角色：`admin`（第一位註冊者自動取得）／`editor`（可編輯）／`viewer`（唯讀）。

## 匯出如何保持相同格式？
Supabase 只儲存「輸入值」與「系統內的修改」；原始 Excel 以**範本**存於 Storage。匯出時直接修補範本 xlsx 內部 XML，
只改動被編輯的儲存格，因此樣式、公式、欄寬、合併、註解、條件式格式完全不變，並設定 `fullCalcOnLoad`，
Excel 開啟時自動重算所有公式（已以 LibreOffice 驗證：修改數量後 `=M*N` 正確重算，無公式錯誤）。
公式欄在系統內唯讀（請改輸入欄）。新增列只會附加在工作表最後。

## 部署步驟
1. **建立資料表**：Supabase Dashboard → SQL Editor → 貼上 `supabase/schema.sql` 全部內容 → Run。
2. **Auth 設定**：Authentication → Providers → Email 啟用。若不想收驗證信，可關閉 *Confirm email*。
   Authentication → URL Configuration 的 Site URL 填入你的 GitHub Pages 網址。
3. **推到 GitHub**：建立 repo，上傳本資料夾全部內容 → Settings → Pages → Branch: `main` / root。
4. **首次使用**：開啟網站 → 註冊（第一位成為 admin）→ 資料管理 →
   ① 選原始 Excel 按「上傳範本」 ② 按「載入初始資料」。
5. 之後日常：登入編輯 → 資料管理 →「產生並下載 Excel」。

> `js/config.js` 內是 publishable key（可公開）；資料由 RLS 保護，未登入者讀不到任何資料。
> 先試用可在網址加 `?demo=1`（不連 Supabase，編輯存在瀏覽器本機）。

## 更新資料來源（新版 Excel）
```
python3 tools/extract.py 新版.xlsx data/seed   # 需 openpyxl
```
再於「資料管理」上傳新範本並按「載入初始資料」（不會清除既有修改）。

## 資料模型
`sheets`（欄位標題/合併/欄寬）、`sheet_rows`（cells 原始輸入、calc 公式快取、fx 公式欄位、edits 修改）、`audit_log`、`profiles`。
儀表板以大項標題列的 SUBTOTAL 快取值為基準，再加上系統內修改的差額，故編輯後即時反映。
