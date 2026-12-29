# 2026-12-29 第三場作業：運費模組、分層測試、GitHub Actions


## Context
依 `docs/challenge.md` 完成三項挑戰：① Shipping 模組 + Unit Test；② Integration / E2E / Postman；③ GitHub Actions。
現況：測試在 `tests/`（6 個 supertest API 測試，直接寫入 `database.sqlite`）；結帳頁運費寫死（滿 500 免運、150 元，與後端無關）；`orders` 表無運費欄位。
使用者決定：測試統一放 `tests/`，分 `tests/unit/`、`tests/integration/`、`tests/e2e/`；附加費以兩個 checkbox 指定。

## 挑戰一：Shipping 模組

### `src/utils/shipping.js`（新）
- 常數：`HOME_DELIVERY_FEE=120`、`CVS_PICKUP_FEE=60`、`FREE_SHIPPING_THRESHOLD=1500`、`REMOTE_AREA_SURCHARGE=200`、`URGENT_SURCHARGE=250`、`SHIPPING_METHODS=['home','cvs']`
- `calculateShipping({ subtotal, shippingMethod, isRemoteArea, isUrgent })` → `{ baseFee, remoteSurcharge, urgentSurcharge, shippingFee, freeShipping }`
  - 小計 ≥ 1500 → baseFee 為 0（只免基本運費，附加費照收）
  - shippingMethod 不合法、subtotal 非非負整數 → throw
- `validateShippingInput(body)` → 回傳錯誤訊息或 null，供路由用

### DB（`src/database.js`）
- `DB_PATH` 環境變數（預設 `database.sqlite`，可設 `:memory:`）
- 沿用既有 try/ALTER 遷移模式新增：`subtotal INTEGER`、`shipping_fee INTEGER DEFAULT 0`、`shipping_method TEXT DEFAULT 'home'`、`is_remote_area INTEGER DEFAULT 0`、`is_urgent INTEGER DEFAULT 0`

### 訂單路由（`src/routes/orderRoutes.js`）
- POST `/api/orders` 新增 body：`shippingMethod`（預設 `home`，維持舊呼叫相容）、`isRemoteArea`、`isUrgent`；不合法 → 400 `VALIDATION_ERROR`
- `total_amount = subtotal + shippingFee`，於既有 `db.transaction()` 內寫入
- 回應與 GET 詳情加入 `subtotal`、`shipping_fee`、`shipping_method`、`is_remote_area`、`is_urgent`
- 更新 JSDoc `@openapi`；另加 GET `/api/shipping/quote?subtotal=&shippingMethod=&isRemoteArea=&isUrgent=`（新 `src/routes/shippingRoutes.js`，掛於 `app.js`），讓前端試算與後端用同一套規則

### 前端
- `views/pages/checkout.ejs` + `public/js/pages/checkout.js`：配送方式 radio（宅配 120／超商 60）、「偏遠地區 +200」「當日急件 +250」checkbox；摘要顯示基本運費、各附加費、總計（呼叫 quote API）；送出時一併帶入。元素加 `data-testid` 供 E2E
- `order-detail.ejs`、`admin/orders.ejs`：顯示小計、運費明細、配送方式

### 測試搬遷與 Unit Test
- `git mv tests/*.test.js tests/unit/`、`tests/setup.js` → `tests/helpers/setup.js`（作業說明以原有測試併入 `test:unit`）
- `tests/unit/shipping.test.js`：涵蓋作業列的 8 情境 + 非法輸入
- 原有測試改走暫存 DB：`vitest.unit.config.js` 以 `globalSetup` 設 `DB_PATH` 為 `os.tmpdir()` 下的檔案並於結束時刪除，不再動 `database.sqlite`；`env` 給 `JWT_SECRET`、`NODE_ENV=test` 預設（CI 無 `.env`）
- 原有 `orders.test.js` 視需要補 shipping 欄位斷言

### 文件
更新 `docs/FEATURES.md`、`ARCHITECTURE.md`、`TESTING.md`、`DEVELOPMENT.md`、`CHANGELOG.md`、`CLAUDE.md` 指令表；`npm run openapi` 產出 `openapi.json` 並提交。計畫依慣例存 `docs/plans/`，完成後移至 `archive/`。

## 挑戰二

### Integration（`tests/integration/order-flow.test.js`，`vitest.integration.config.js`）
- `DB_PATH=:memory:`（單一檔案內共用一個 module 實例）
- `beforeEach`：註冊測試會員；`afterEach`：刪除該會員的 order_items / orders / cart_items / user，並還原被改的庫存
- 情境：登入 → GET 商品 → 加入購物車 → 建立含配送資訊之訂單 → 驗證狀態碼與 `{data,error,message}`、orders / order_items 寫入、運費、總額、庫存扣除、購物車清空
- 失敗情境：庫存不足（購物車數量 > 庫存）、非法 shippingMethod → 無殘留訂單、庫存不變；另以 `vi.spyOn` 讓交易中途拋錯（例如 mock prepare 的 insert item）驗證 rollback

### E2E（Playwright，`tests/e2e/checkout-ecpay.spec.js`，`playwright.config.js`）
- devDependency `@playwright/test`；`baseURL: http://localhost:3001`，**不設 webServer**；chromium、headed 可選、timeout 放寬（綠界頁面）
- 流程依作業 16 步；登入帳密由 `E2E_EMAIL`/`E2E_PASSWORD` 讀取，預設 `.env.example` 之 admin 測試帳號
- 綠界 staging 頁之選擇器（網路 ATM、台灣土地銀行、前往付款、提示視窗、Save、返回商店）實作時以 Chrome 實際探查後再定；popup 與 dialog 以 `page.on('dialog')`/`context.waitForEvent('page')` 處理
- 返回後 `/orders/:id?payment=pending` 會呼叫 check-payment；斷言畫面「已付款」，並以 API `GET /api/orders/:id` 斷言 `status === 'paid'`；`page.screenshot` 存 `tests/e2e/screenshots/`（gitignore）

### Postman（`scripts/generate-postman.js`）
- devDependency `openapi-to-postmanv2`；`npm run postman` = `npm run openapi && node scripts/generate-postman.js`
- 後處理：URL 改 `{{baseUrl}}`；collection variables `baseUrl=http://localhost:3001`、`token`、`sessionId`；collection 層 auth bearer `{{token}}`，無 security 的 API 設 `noauth`；cart 類帶 `X-Session-Id: {{sessionId}}`；login/register 加 test script `pm.collectionVariables.set('token', ...)`；寫出後 `JSON.parse` 自我驗證
- 輸出 `postman/flower-shop.postman_collection.json`（gitignore）

### package.json scripts
`test:unit`、`test:integration`、`test:e2e`（`playwright test`）、`postman`；`test` 改為 unit + integration。
`.gitignore` 加：`postman/`、`test-results/`、`playwright-report/`、`tests/e2e/screenshots/`、`blob-report/`。

## 挑戰三：`.github/workflows/test.yml`
- on push / pull_request；ubuntu-latest、Node 22、`npm ci`
- 兩個獨立 step：`npm run test:unit`、`npm run test:integration`；env `JWT_SECRET: ci-test-secret`、`NODE_ENV: test`
- 不跑 E2E、不啟服務。推送至 GitHub 前會先徵詢汝。

## 驗證
1. `npm run test:unit`、`npm run test:integration` 全綠；跑前後 `database.sqlite` 的 mtime / 訂單數不變
2. `npm run postman` 產出檔可 `JSON.parse`，檢查變數與 login script
3. 啟動 `npm run start` 後 `npm run test:e2e` 通過，截圖存在
4. 瀏覽器手動看結帳頁運費切換正確
5. `npx yaml-lint`/`actionlint`（若有）檢查 workflow；推送後 `gh run watch` 確認通過

## 追加
- GitHub Actions run Summary：仿 rr-web-testing 之 summary-reporter，以 Vitest reporter 產出 Markdown 表格
