# 計時畫面廣播

如果只需同一個場地／Wi-Fi 廣播，可以改用 [區網模式](lan.md)，不必部署雲端服務。

## 架構

Tools 預設使用 `wss://sync.bearwowo.party`；取得建立房間金鑰後即可開啟廣播。
自訂服務位址可在「進階連線設定」修改，也可按「恢復預設服務」。
先前儲存的試用入口 `wss://original-trackback-relate-screensaver.trycloudflare.com` 會自動改用預設服務。
建立房間金鑰不會內建在前端。

GitHub Pages 提供主控與觀看網頁。`server/sync.mjs` 是可部署在託管平台的 Node.js WebSocket 服務，保存目前狀態並推送給觀看端。無需把整個前端搬離 GitHub Pages。

這個版本提供自有同步服務程式，不需 Supabase/Firebase 專案。雲端帳號與服務尚未代為建立，設定好後即可使用。

主控送出狀態變更及每 3 秒一次心跳，觀看端依時間基準自行更新畫面。連線時往返量測校正裝置時差；這不是影格精準的 timecode，網路延遲仍會影響狀態切換。

## 在 Render 或其他 Node.js 平台部署

1. 建立 Web Service，連接本 repository。
2. 使用 Node.js 24；Build command：`npm ci --omit=dev`；Start command：`npm run sync:server`。
3. 設定以下環境變數：

| 變數 | 值 |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | 使用平台提供值；本機預設 8787 |
| `ALLOWED_ORIGINS` | `https://andyue.github.io`，自訂網域時改成實際 origin，不含路徑；多個以逗號分隔 |
| `CREATE_KEY` | 自行產生的長隨機金鑰，只交給操作主控的人 |
| `DATA_FILE` | 建議設定為持久磁碟上的 `/var/data/showtimer/rooms.json` |

4. 健康檢查路徑設為 `/health`。
5. **只執行一個 instance**。若使用持久磁碟，將上述目錄掛載於持久磁碟；若未設定 `DATA_FILE`，重啟或部署服務會清除房間，需要重新分享觀看連結。
6. 取得平台的 HTTPS 網址後，將協定改為 `wss://`，填入 ShowTimer Tools 的「同步服務位址」。
7. 在 Tools 輸入 `CREATE_KEY`，按「開啟廣播」。掃描 QR Code 或分享唯讀觀看連結。

可在 GitHub repository 的 Actions variables 設定 `VITE_SYNC_URL` 作為預設位址；不設定也可在 Tools 手動填入。**不要把 CREATE_KEY 或主控憑證設成 VITE 環境變數**，因為建置後任何人都能讀到。

平台費用、休眠策略請依方案自行確認。正式演出選擇不休眠的服務，避免演出中重部署。

參考：[Render Node.js 部署](https://render.com/docs/deploy-node-express-app)、[Render WebSocket](https://render.com/docs/websocket)。

## 本機測試

分別開啟兩個終端機：

```sh
npm run dev
```

```sh
npm run sync:server
```

瀏覽器開 `http://localhost:5173`，服務位址填 `ws://localhost:8787`，本機預設金鑰留空。這個 localhost 連結僅能在同一台電腦使用；要讓手機觀看，請先部署 WSS 服務。

## 權限與恢復

- 建立房間金鑰只在此次連線期間留於記憶體；房間主控憑證放在 sessionStorage，重新整理後可接回。關閉分頁後可能無法接回，請重新建立房間。
- 觀看連結只包含隨機觀看 token，以 URL fragment 分享；不含主控 token，也不允許 publish/end 或 OSC 控制。
- 同一房間只允許一個主控連線。複製主控分頁若出現衝突，關閉其他主控後重新連線。
- 觀看連結屬持有連結即可觀看。不要公開分享私人演出連結；停止廣播即可撤銷。
- 廣播預設同步全部 Q Marks（時間、段落與備註），以及演出名稱、目前／下一段、狀態及計時基準。接收端唯讀，新增、修改、刪除標記會即時更新；晚加入或重連也取得完整清單。
- 每份廣播快照上限為 8 MB；若超過，主控會顯示提示並暫停傳送，本機計時仍正常。資料量會隨標記與備註增加，先前純計時的流量估算不適用於大型 Q Mark 清單。
- 斷線時觀看端保留最後狀態並顯示「時間僅供參考」；可能不知道主控已暫停或換段。重連取完整狀態，不補執行舊操作。
- 房間最後更新後 24 小時到期。停止廣播時立即移除房間；若停止時沒有連線，遠端房間會等到期才清除，觀看端顯示主控離線。
- 服務有封包大小、訊息速率與最多 100 個房間限制。公開大規模使用需另外設置入口限流及共用資料庫，目前設計為單一服務的小型演出使用。
- 手機應維持觀看頁在前景，可按「保持螢幕亮起」。系統可拒絕或撤銷，回前景會重新同步。
- 請只在一個分頁操作同一台裝置的本機 Show File，以免 localStorage 互相覆寫。

## 顏色標籤與觀看篩選

Tools 的「Q Mark 顏色標籤」可新增、改名、改色與刪除標籤（最多 32 個）。
新 Show File 與沒有標籤設定的舊檔預設紅、藍、綠、紫四個顏色，可改名或再新增。
Q Marks 只保留「顯示標籤」一列，選取的顏色也會套用到新 Q；全部或未分類時新增無顏色 Q。每筆 Q 的下拉選單可多選或清除全部顏色。
Q Marks 與廣播觀看頁各自提供「全部／未分類／標籤」篩選，多選時顯示符合任一標籤的紀錄，編號保留原順序。
篩選只影響該裝置畫面，不會限制資料存取；廣播仍傳送全部 Q Marks。
標籤定義與指派會保存在 JSON、CSV，舊 Show File 沒有標籤時仍可使用。
刪除標籤會移除各筆紀錄上的該標籤，但不會刪除 Q Marks。

主計時上方的小時鐘顯示裝置本地的 24 小時制時間，主計時暫停時仍會繼續走動；它不是跨裝置同步的 timecode。

Q Mark 列尾以色塊開啟多選選單，⊠ 表示無顏色，× 刪除該筆。標籤以整列淡色底呈現，不占用 Note 空間；多色以分區底色表示。
點擊 Q Mark 時間可輸入 HH:MM:SS，Enter 或離開欄位儲存，Escape 取消。分、秒須為 00–59；修改不影響主計時或現有列順序，並會同步廣播與保存在匯出檔。

## 持續提示與 Q 拖曳

Q 左側的 `=` 可用滑鼠或觸控拖曳到另一列，也可聚焦後用上下鍵移動。Note 與時間隨原 Q 移動，重新編號不改寫既有 Note。

- 點 Master 大時鐘：Master / Client 全畫面邊緣持續閃亮紅框，每秒 4 個完整 on/off 週期；內容不閃。
- 再點 Master 大時鐘：兩端改為綠框，4 秒後消失。
- 點 Mark number：Client 全畫面只顯示該 Q 的 Note 欄文字與提示邊框，不顯示時間、標題或清單。Note 空白就保持空白。
- 再點同一 Mark number 或 Master 大時鐘：綠框維持 4 秒，然後恢復原本 Client 畫面。點另一個 Mark number 會切換 Note 並繼續紅框。

持續提示使用既有 authenticated `publish` snapshot 的 `attention` 欄位傳送；每 3 秒 heartbeat 更新。Client 只在 host online、連線同步且快照未超過 10 秒時顯示。晚加入／重連取得目前提示，綠框以 server clock deadline 判斷，不重新計算 4 秒。Master 重新載入或斷線會清除本機提示。提示不寫入 Show File。

既有同步服務可轉送附加欄位，因此這次只需更新 Master 與 Client 網頁，不必更新或重啟 Dell 容器。兩端請重新整理以取得新版。舊版 `attention-v1` 事件接收仍保留，供舊 Master 相容使用。

## 手機測試版

GitHub Pages 部署完成後，手機可開啟 [ShowTimer 測試版](https://andyue.github.io/ShowTimerPWA/staging/)。頁面有「ShowTimer 測試版」標示，並使用獨立的瀏覽器儲存空間。測試網站是公開網址，建立廣播房間仍需要服務端金鑰。

要測試尚未合入正式版的改動，將候選版本推到 GitHub 的 `staging` 分支，再到 Actions → **Deploy GitHub Pages** → **Run workflow**，選 `main` 執行。工作流程會將 `main` 建置為正式版，將 `staging` 建置到測試路徑。尚未建立 `staging` 分支時，測試路徑會使用 `main` 的程式碼。

測試版預設使用既有雲端同步服務。若有獨立測試伺服器，將它的公開 `wss://` 網址設成 GitHub Actions repository variable `VITE_STAGING_SYNC_URL`，並在測試伺服器的 `ALLOWED_ORIGINS` 加入 `https://andyue.github.io`。建立房間金鑰保留在服務端，使用時從 Tools 輸入。

在測試版的 Tools 開一個新廣播房間，讓手機掃描觀看 QR Code。確認手機連結在 `/ShowTimerPWA/staging/`，測試開始、暫停、換段，以及切換 App 或鎖屏後回到觀看頁是否恢復同步。

### 主控退出後恢復廣播

同一台主控重新開啟 ShowTimer 時，到 Tools 按 **Resume last broadcast**。只要原房間仍在，觀看端可繼續使用原 QR Code，且不需要再輸入開房金鑰。房間資料保存在同一個瀏覽器設定檔和版本（正式版或測試版）內。**Stop broadcast** 會在連線時結束房間。同步服務重啟時需要持久磁碟上的 `DATA_FILE` 才能保留房間。

## 現場交棒

主控和接手裝置需要使用支援交棒的 ShowTimer 前端，並連線到同一台支援 `handoff-v1` 的同步服務。交棒僅轉移目前房間的主控權限。

1. 原主控在 Tools 的 **Hand off broadcast** 產生邀請，再私下交給下一位操作者。邀請有效兩分鐘，也可以提前取消。原主控在交棒完成前應保持連線。
2. 接手者在 Tools 選 **Take over a broadcast**，貼上邀請並按 **Take over broadcast**。邀請包含同步網址。接手裝置會載入原演出的專案與執行中的計時，取代目前的本機專案，並直接開始廣播。
3. 交棒完成後，舊主控憑證失效。觀看端沿用原 QR Code 或連結，不必重新掃碼。

## 觀看端系統通知

具備 Web Push 的同步伺服器可在觀看端切到其他 App 或鎖屏時，發送 Q Alarm 啟動／解除、Act 開始、進入 Intermission 及倒數第一次跨過一分鐘的通知。提醒依當時的演出狀態發送，心跳重複送出同一狀態時不會再通知。推播有效期為 15 秒，接收時間仍取決於手機與網路。

- Android 的支援瀏覽器可在觀看頁點 **Enable system notifications** 並允許通知。
- iPhone／iPad 請把 ShowTimer 加到主畫面。從主畫面開啟後，在 Tools 的 **Open a viewer link** 貼上同一個測試版觀看連結，再按 **Enable system notifications**。
- 通知按房間啟用，觀看頁可用 **Turn off system notifications** 關掉該房間的通知。房間結束後，伺服器會清除它的訂閱。開啟通知後，即使觀看端的 WebSocket 暫時離線，伺服器仍可送出推播。
- 同步服務需設定 `VAPID_SUBJECT`、`VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`。私鑰只留在伺服器。測試站的 Kubuntu 入口仍限 tailnet 存取；點通知回到觀看頁時，裝置需要能連到該入口。

## ShowTimer Client PWA

在手機瀏覽器開啟 [ShowTimer Client 測試版](https://andyue.github.io/ShowTimerPWA/staging/client/)，再加入主畫面。Client 首頁可按 **Scan QR code** 開啟相機，或貼上從 LINE 等通訊軟體收到的完整觀看網址。加入房間後會留在 Client 內，並可點 **Enable system notifications** 訂閱通知。需要換房時按 **Join another room**。測試站仍需要手機連上 Tailscale。

## Client：選擇聆聽 Q Mark 群組

Client 加入房間後，`Listen to Q groups` 可多選 Q Mark 顏色標籤，或選 `Listen to all`。預設全部聽；多選採符合任一標籤即接收，同一提醒不會因多個標籤重複發送。`Untagged` 代表無標籤 Q。取消所有群組代表不收 Q 提醒，仍接收全體大時鐘提醒。Q 清單的顯示篩選與聆聽選擇分開。

- Master 點大時鐘的啟動與解除屬全體提醒，不受群組選擇影響。
- 點 Q 編號的提醒依群組接收；同一 Q 或 GO 解除時使用啟動時的群組。若提醒中修改／刪除 Q 標籤，原接收群組仍能收到解除。
- 切換到另一組的 Q 時，原組背景通知會收到解除，新組收到啟動；前景移除不屬於自己的 Q 提示。
- Act 開始、中場開始與最後一分鐘等既有全體時間通知維持不變。
- 群組設定按伺服器與房間保存。未開啟系統通知時保存在瀏覽器；開啟後以伺服器保存並確認的訂閱設定為準。修改等待確認期間不可再次操作；中斷／逾時會重新連線核對。共用同一推播訂閱的分頁會同步已確認設定。
- 被刪除的已選群組會顯示提示，不會自動變成全部聽；可以手動改選或按全部聽。
- 新 Master 會在提醒中記錄 `target` 與當次 `tagIds`。舊 Master 未帶此資訊時以 Q 查找群組，但無法辨識帶 Q ID 的解除究竟來自大時鐘或 GO。因此完整規則需 Master、Client 與廣播服務一起更新。
- 後端需宣告 `push-groups-v1`。舊後端仍支援全部聽；Client 不會對不支援群組的伺服器假裝已啟用背景群組篩選。

此篩選控制提醒，不是資料權限：Client 仍收到完整廣播快照。已交給系統推播服務的通知可能延遲到達，修改群組無法撤回已送出的通知。實際鎖屏通知仍需裝置授權並受作業系統送達機制影響。

### 部署與回復

1. 保留現有映像及 Compose override，備份廣播 rooms 資料與設定，不在輸出顯示憑證。
2. 新廣播映像需包含 `server/listening.mjs`、`server/push.mjs`、`server/sync.mjs`。先在獨立測試環境執行 `node --test tests/listening.test.mjs tests/network.test.mjs`。
3. 取得正式容器更新／重啟同意後，僅替換 ShowTimer sync 的映像；沿用既有資料卷、VAPID 設定及網路。後端先更新，舊版 Client 訂閱仍預設全部聽。
4. 再發布新版 Master／Client PWA，並提供同步修改的 Desktop。請現有 Master 重新載入／重開以取得全體時鐘標記。
5. 以兩台實機驗證不同組、重疊多選、全部聽、未分類、GO／大時鐘解除、切換 App、鎖屏及重新連線。程式測試以推播出口替身驗證接收對象，不能替代 APNs／FCM 的實機送達測試。
6. 如需回復，先告知使用者暫時改為全部聽，再回復前端與既有 sync 映像；舊服務不支援群組篩選。一般映像回復可沿用 rooms 資料（舊版忽略額外 listening 欄位），不應覆蓋部署後的新房間／訂閱資料。

2026-12-18：Dell sync 已更新為 `showtimer-trial-sync:release-b9f01b4`。備份位於 `/home/abe/server/showtimer-trial/backups/listening-20261218/`，候選建置來源位於 `/home/abe/server/showtimer-releases/listening-20261218/`。獨立容器測試與正式健康檢查通過，8 個既有房間保留；其他容器的 ID、啟動時間與重啟次數未變。
