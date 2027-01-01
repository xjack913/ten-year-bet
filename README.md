# 跟岳母的十年之約

https://bet.xjack.tw

岳母 aka 波段操作派，對上我 aka 大盤市值仔。2026/9/30 收盤起算，首局三個月，之後每半年各自重新起算報酬率，共 21 局。最後一局於 2036/12/31 結算，2037/1/1 公布十年累計成績。

## 資料怎麼來

| 檔案 | 內容 | 誰更新 |
|---|---|---|
| `data/config.json` | 我的起算日、配置、起算收盤價 | 開賽時寫定，不再改 |
| `data/prices.csv` | 0050、009826 每日收盤價（臺灣證券交易所） | GitHub Actions，每個交易日收盤後（見下方「每日更新排程」） |
| `data/dividends.csv` | 除息紀錄（臺灣證券交易所除權除息計算結果表） | 同上 |
| `data/taiex.csv` | 發行量加權股價指數每日收盤（臺灣證券交易所），只用來在走勢圖畫比較線 | 同上 |
| `data/xjack.json` | 我的每日淨值與持股（網頁讀這個） | 同上，由 `scripts/update_xjack.py` 產生 |
| `data/settlements.json` | 每局結算：雙方淨值 | 每局結算時手動填 |

遇到腳本沒辦法自動處理的狀況（ETF 分割、股票股利、單日漲跌超過 25%、缺價），Actions 會直接失敗，網站停在上一次的正確資料，等人工處理。

### 每日更新排程

靠 GitHub Actions 自己的 schedule：週一到週五 15:30（台北時間）。GitHub 的 schedule 常延遲好幾個小時（2026 年 10 月實際都在 20:30～01:00 之間才跑），所以網站通常是當天晚上才更新到當日收盤。重複跑沒關係，沒有新資料就不會 commit。

證交所偶爾會暫時擋 GitHub 的連線（2026/12/1 遇過，連線被拒或回傳非資料頁面，幾分鐘到幾小時後恢復）。所以腳本遇到失敗會等 30 秒、1、2、4 分鐘重試，另外週二到週六早上 09:30 再排一次備援，前一晚沒更新成功就會補上。

急著看今天的收盤價，可以到 Actions →「每日更新與部署」→ Run workflow 手動跑。

Worker 裡留有準時觸發的程式（Cron Trigger 呼叫 GitHub API 跑這個 workflow），但目前沒開，因為要多放一把 GitHub token 在 Worker 裡。要開的話：建一把 fine-grained token（Repository access 只選 ten-year-bet，Permissions 只開 Actions: Read and write），在 `counter/` 執行 `npx wrangler secret put GH_TOKEN` 貼上，把 `wrangler.toml` 的 `[triggers]` 取消註解，再 `npx wrangler deploy`。

## 瀏覽人次

`counter/` 是 Cloudflare Worker＋D1，網址 `https://bet-api.xjack.tw/views`（GET 讀、POST +1，POST 只收 bet.xjack.tw 來源）。只存一個數字，不記 IP 或個人資料。同一個分頁工作階段只算一次。

## 場邊押注

網頁上讓大家猜每一局誰贏，純好玩、不用錢、沒有獎品。跟瀏覽人次共用同一個 Worker＋D1：

- `GET https://bet-api.xjack.tw/bets`：目前開放下注的局（`open`）、各局押岳母／叉傑克的人數（`rounds`）。
- `POST /bets`，內容 `{"round":1,"side":"mil|me","token":"..."}`：押一注，只收 bet.xjack.tw 來源。
- 每局下注到該局結算日 13:30（收盤）截止，截止後自動開放下一局；第 21 局截止後就不能再押。
- 同一個裝置（瀏覽器自己產生的隨機 token）每局一注，押了不能改。
- 同一個連線來源每局最多 20 注，擋有人狂灌。來源只存「祕密鹽＋局數＋IP（IPv6 取 /64）」的雜湊，每局換鹽，無法還原成 IP；祕密鹽放在 Worker secret `BET_SALT`。
- 逐筆紀錄在 `bets` 表，各局人數另存在 `counters`（`bet:<局>:<mil|me>`），網頁讀人數不必掃全表。
- 誰贏照 `data/settlements.json` 判斷，所以結算時不用另外處理押注，填好淨值、紀錄表就會顯示「岳母勝／叉傑克勝」和押中比例。

## 部署 Worker

在 `counter/` 執行（要先 `npx wrangler login`）：

1. 第一次或 schema 有改：`npx wrangler d1 execute bet-counter --remote --file schema.sql`（全部是 `IF NOT EXISTS`，重跑不會動到資料）
2. 第一次：`npx wrangler secret put BET_SALT`（貼一串隨機字，之後不要換，換了同來源上限會重算）
3. `npx wrangler deploy`

本機測試：`npx wrangler dev --var BET_SALT:devsalt --var DEV_ORIGIN:http://localhost:8000`，網頁從 `http://localhost:8000` 開就會接到本機 Worker；要模擬別的時間點可再加 `--var DEV_NOW:2027-07-02T00:00:00Z`。

## 每局結算

1. 在 `data/settlements.json` 該局填入 `settled_on`（實際結算交易日）、`xjack_nav`（我那天的淨值，從 `data/xjack.json` 抄）、`mil_nav`（岳母的淨值）、`post_url`（粉專結算文網址）。
2. push 到 `main`，網站自動重新部署。

兩個淨值都有值，那一局才算完賽，比數板才會亮燈。

## 計算方式

每局各自從 0% 起算，首局以 10 為基準並計入買進費用。此後單局報酬率＝本局結算淨值 ÷ 自己上一局的結算淨值 − 1。每局只比該局報酬率，持股、現金與單位數照帳本延續。加權指數按同一局的起始交易日歸零，僅供對照。

第 21 局於 2036/12/31 結算，2037/1/1（台北時間）才公布十年累計報酬率，以第 21 局結算淨值 ÷ 10 − 1 計算。全程勝場數單獨呈現。局數同時影響 data/settlements.json 與 counter/src/index.js，改動時須分別部署 Pages 和 Worker。

兩邊都用淨值法，100 萬本金等於每單位 10 元。岳母中途有存提款就換算成單位數增減，所以資金進出不影響成績。

我這邊是試算帳本：買整股、手續費 0.1425%（最低 20 元）、零頭留現金、台幣計到元捨去；配息在除息日買回同一檔；每年第一個交易日再平衡回 70/30（賣出另扣 0.1% 證交稅），第一次在 2028 年初。完整規則寫在網站「怎麼比」那一段。

這不是投資建議，只是公開記錄一個真實的實驗。

## 首頁摘要、搜尋與分享

部署時由 `scripts/render_homepage.py` 把當期試算、已公布戰報、原文連結和更新日寫進 HTML。網頁、JSON-LD、社群摘要和 sitemap 共用相同資料，台北時間未到公布日，不產生該局結算摘要。原始資料庫是公開的，尚未公開的淨值和帳戶原件不要先上傳。手動大改內容時更新 `CONTENT_DATE`，日常行情與結算日自動帶入。請在乾淨副本執行產生器，保留版本庫原始模板。

- `/#report` 是最新戰報，`/#round-1` 等錨點連到已公開的歷局戰報。常見問題在 `/#faq`。
- `robots.txt` 允許公開頁面被擷取。`llms.txt` 只提供閱讀導覽。搜尋收錄、排名或 AI 引用需由外部服務確認。
- 離線驗證執行 `python -m unittest discover -s tests`。已安裝 Playwright 和 Chrome 的環境可再執行 `python tests/browser_analytics.py`。測試攔截所有瀏覽器請求，不會送出正式票、瀏覽量或 GA4 資料。

## GA4 報表

與個人網站共用資料串流，報表請篩選「主機名稱」等於 `bet.xjack.tw`。只有正式來源載入 Google tag。追蹤流量時使用工作階段來源、媒介和廣告活動。LINE、Facebook、複製邀請分別標記來源，活動名稱為 `round_局號`。

| 事件 | 記錄時機 |
| --- | --- |
| prediction_view | 首次載入成功，這台裝置可以選邊 |
| prediction_start、prediction_cancel | 開始選邊、按再想想 |
| prediction_submit | 送出確認 |
| prediction_success | 伺服器確認新增一票 |
| prediction_duplicate | 伺服器回覆已投過，不計入成功 |
| prediction_error、prediction_load_error | 送出失敗、初始載入失敗 |
| ticket_download、ticket_download_error | 啟動下載票根、產圖失敗 |
| share_click、invitation_copy、invitation_copy_error | 點開分享、複製成功、複製失敗 |
| chart_round_change、recap_click、faq_open、theme_change | 手動切換走勢、開結算文、展開問答、切換配色 |

以不重複使用者建立 `prediction_view → prediction_start → prediction_submit → prediction_success` 漏斗。以伺服器統計作為正式票數，分享點擊只表示打開分享入口。事件參數包含 `round_number`、`error_reason`、`method`、`question_id`、`theme_mode`，不傳送選邊內容、投票識別碼或票根。需要以參數切分報表時，確認資源內對應的事件範圍自訂維度。GA4 關鍵事件以 `prediction_success` 為準。
