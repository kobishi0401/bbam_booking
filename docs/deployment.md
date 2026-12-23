# BBAM 預約修正與部署

## 預約規則

- 以台北日期計算。週一至週五每天最多 3 組，週六不設每日組數上限，週日及指定公休日休息。每筆成立的預約算一組，人數不影響名額，同一手機仍最多保留 3 筆未到期預約。
- 開放當月及後兩個月份。14:00～19:30 每半小時提供一個開始時間，每組使用 60 分鐘，19:30 末班到 20:30 結束。試算表原本的提前預約限制仍有效。
- 17:30 預約會占用 17:30～18:30，17:00 和 18:00 因重疊而停用。若沒有其他限制，16:30 及 18:30 仍可選。
- 公休設定保留原本包含結尾時段的規則。17:00 開始公休時，16:00 可選，16:30 不可選。20:00 開始公休也會停用 19:30 末班。
- 取消、待付款、待付保證金及未付款都不占時段或名額。線上送出和確認保證金時都會加鎖，再依最新的試算表檢查。
- 舊預約照常計入。此次更新不會取消、移動或改寫既有預約和日曆事件。新建立的日曆事件長度為 60 分鐘。

## 更新現有系統

1. 執行 `npm ci` 和 `npm test`，使用 `npm run dev` 測試完整流程。請勿將正式環境的 Turnstile 設成測試模式。
2. 備份 Apps Script 現有程式並記錄部署版本。確認專案內其他修改已保留，再用 `backend/code.js` 更新對應的程式碼檔。保留既有指令碼屬性、工作表與觸發器。本次無須執行 `setupBookingSystem` 或搬移資料。
3. 在「部署 → 管理部署作業」找到與 `index.html` 的 `API_URL` 相符的網頁應用程式，編輯並選「新版本」，保留原網址、執行身分及存取設定。
4. 用原網址查詢 `?action=getSettings`。確認回應中 `settings.booking_minutes` 為 60、`settings.weekday_group_limit` 為 3，且 `bot_required` 為 true。用當月及可預約日期比對 `getMonthAvailability&month=YYYY-MM` 和 `getAvailability&date=YYYY-MM-DD` 的時段。只用 GET 驗證可避免寫入正式資料及觸發通知。
5. 確認新後端後再合併前端至 `main`，並在 [預約網站](https://booking.bbam.com.tw/) 確認日期與時段。若需回退，先還原前端，再將同一部署切回原版本。

## 保證金確認方式

線上收到 deposit_required 只在提交紀錄保存請求結果並通知客服，不建立正式預約、不占位。客人聯繫 LINE 後，客服可把必要資料填入預約表 A:H，H 設為「待付款」，人數沿用選單標示。

核對款項後，使用安全確認函式；不要直接將 H 改為「確認」，那樣會繞過容量檢查。

容器綁定指令碼：在指定試算表選一筆待付款列，執行 confirmDepositBookingFromSelectedRow。

獨立指令碼：新增下列管理者執行函式，把 42 改為真實待付款列號，再執行 confirmPaidBooking。管理函式沒有公開 API。

```js
function confirmPaidBooking() {
  return confirmDepositBooking(42);
}
```

確認時會加鎖並重新檢查日期、公休、提前限制、一小時間隔、當日組數與同手機三筆限制。時段被訂走時拋出錯誤，該筆維持待付款，客服與客人安排其他時段。確認成功才成立並建立日曆、寄確認信、通知 LINE。

取消仍以 H 欄「取消」為準。需保留可授權的 onSheetEdit 安裝型編輯觸發器、sendDailyReminders 每日觸發器，以及 cleanupSubmissionLog 清理觸發器；本次未驗證線上觸發器設定。

<details>
<summary>2026-10-09 歷史部署與驗收紀錄</summary>

以下紀錄保留當時的網址與測試結果。現行部署請以上方步驟及 index.html 中的 API_URL 為準。

## 已查到的線上版本差異

- booking.bbam.com.tw 目前前端指向 AKfycbww… 舊部署。該部署 getSettings/getHolidays 成功，但 getAvailability 回覆未知 action。
- 雲端改動紀錄的 AKfycbxf… 新部署能讀設定（3 小時、Turnstile 啟用），但 getHolidays/getAvailability 回 SERVICE_UNAVAILABLE。
- GitHub 原前端沒有 requestId/botToken，且傳送「1 人」等字串；提供的 base 要求 requestId、數字人數及 Turnstile。隔離測試已重現拒絕提交。
- GitHub 的 backend/code.js 原本是空檔。這次加入完整 base 加修正，並非線上部署的備份。
- Sheet A:H 是預約欄位，I:M 是營運欄位，N:S 是系統欄位；setup 保留既有營運欄位。

## 部署順序

1. 在使用者指定的 Apps Script 專案，把原程式另存備份，再完整替換為 backend/code.js。
2. 保留既有指令碼屬性。確認 SHEET_ID 指向指定試算表；TURNSTILE_SECRET/LINE_TOKEN 等密鑰只放屬性。
3. 執行 setupBookingSystem（可重跑），確認 BOOKING_META_COLUMN 對應 N 欄，提交紀錄表已存在。
4. 執行 getHolidays，若失敗，在執行記錄查看問題列號；不要忽略錯誤。
5. 使用下方已驗證的新 Web App 部署，保留公開存取及執行帳號。後續程式更新須更新部署版本。
6. GET 驗收 getSettings/getHolidays/getAvailability：設定為 3 小時、bot_required=true、週六正常可讀、週日不可預約。
7. 確認 getAvailability 成功後，才合併前端 PR。index.html 已指向 AKfycbxlh… 新部署；若實際部署網址不同，合併前必須改成已驗證的網址。
8. 驗證真實 Turnstile、寄信、LINE、日曆及取消 edit trigger。測試正式提交會寫入資料及通知，需事先安排明確測試資料與收件對象。

本次不需更改試算表設定。sat_bookable_months 舊列不再被程式使用，保留作為歷史資料。

## 驗證

```sh
node tests/backend.cjs
node tests/frontend.cjs
```

瀏覽器測試需安裝 Playwright 與 Chromium；或設定 PLAYWRIGHT_CHANNEL=msedge 使用已安裝的 Edge。本次以 Edge 執行。API/Turnstile/通知全部隔離，不建立正式預約。

已通過 18 項後端測試及瀏覽器流程檢查：週六、週日、單组容量、取消、待付款、跨日提前限制、20:00 公休區間、重複公休日合併、請求重送、付款衝突、灰色註記、選單、手機國碼、安全呈現、保證金提示、衝突後刷新、驗證到期、讀取失敗停止開放。

2026-10-09 已驗證新部署設定、公休日及時段 GET 正常。尚未完成：真實 Turnstile 提交、正式通知與日曆操作、線上 edit/daily/cleanup 觸發器。沒有宣稱線上修復已完成。

## 2026-10-09 新部署唯讀驗收

新部署：https://script.google.com/macros/s/AKfycbxlhMzfsb2aS6ZOy5Fdlm2d5nmHugrOQoLSJ6YMApRIaatS0R1mGTYyWhxVeU6yAJi4jw/exec

getSettings：buffer_hours=3、bot_required=true；getHolidays：41 個日期正常。10/10 週六開放，14:30、15:30 為已預約，17:30～19:30 為設定封鎖。10/11 週日所有時段封鎖，10/12 平日時段可讀；2027-01-01 正確拒絕超出預約範圍。前端已改為此網址。GET 成功不代表正式送出、真實驗證與通知已驗收。

</details>
