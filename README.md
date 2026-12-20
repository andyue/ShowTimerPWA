# ShowTimer

React / TypeScript 演出計時器，前端維持 GitHub Pages 部署。

## PWA 廣播

在 Tools → Broadcast 輸入 Room creation key，按 Start broadcast，再將 QR code 分享給觀眾。PWA 僅提供廣域廣播。

## 本機開發

需要 [Node.js 24](https://nodejs.org/download/release/latest-v24.x/)。

```sh
npm ci
npm run dev
```

## 最新更新

[2026-10-31 Release notes：手機共用 Sub timer 與自動 Qmark 紀錄](CHANGELOG.md)

## 既有功能

- 暫停／恢復：淨演出時間不包含暫停；本次與累計暫停另外計算。
- 每次暫停保留起訖時間與可事後編輯的原因，完成紀錄同時顯示淨演出、暫停和總耗時。
- 暫停中的「結束本段」會確認後結算最後一次暫停；Next 在暫停時不執行。
- Q Mark 使用淨演出時間，暫停時不能新增。
- 執行中與暫停中的狀態可在同一瀏覽器重新整理後恢復。進行中不允許新增、刪除或重排段落。
- Show File 使用 Excel CSV 匯入與匯出，保留暫停明細。
- 一台主控、多台唯讀觀看；預設包含全部 Q Marks 與備註，新增／修改／刪除即時同步；支援 QR Code、晚加入、重連、時間校正與離線提示。

目前專案為瀏覽器網頁，尚未配置離線 Service Worker 或安裝用 manifest；加入主畫面不代表可保證離線啟動。

## 廣域廣播設定

- [雲端廣播部署與使用](docs/broadcast.md)

雲端廣播需先建立同步服務。未設定服務時，本機計時與暫停功能仍可用。

## 驗證

```sh
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
npm run build:pages
```

單元／整合測試包含毫秒精度、多次暫停、CSV 與廣播資料驗證、WebSocket 權限、主控重連與真實 UDP OSC。
瀏覽器測試包含暫停恢復、重載保存、手機觀看端、廣播重連，獨立本機版另測模擬 QLab 指令。
實際 QLab、iOS Safari 與場地網路仍需現場驗收。

## 部署

推送 `main` 後 GitHub Actions 先執行 lint、單元／整合測試與瀏覽器測試，再建置並發布 GitHub Pages。
同步服務為獨立 Node.js 程式，不會由 Pages 自動代管；OSC 橋接也不會部署至 Pages。
