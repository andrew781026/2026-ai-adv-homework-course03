# 更新日誌

所有重大變更皆記錄於此文件。格式參考 [Keep a Changelog](https://keepachangelog.com/)。

## [Unreleased]

### Added
- 配送運費：新增 `src/utils/shipping.js`（宅配 120、超商 60、滿 1,500 免基本運費、偏遠 +200、急件 +250），整合至建立訂單流程
- `orders` 新增 `subtotal`、`shipping_fee`、`shipping_method`、`is_remote_area`、`is_urgent` 欄位（自動遷移）
- 新增 `GET /api/shipping/quote`、`GET /api/shipping/methods`
- 結帳頁新增配送方式與附加費選項；訂單詳情、後台訂單顯示運費明細
- 測試分層：`tests/unit`、`tests/integration`（記憶體 SQLite）、`tests/e2e`（Playwright + 綠界網路 ATM）
- `npm run postman`：由 openapi.json 產生 Postman Collection（`{{baseUrl}}`、`token`、`sessionId`，登入自動存 JWT）
- GitHub Actions `.github/workflows/test.yml`：Unit & Integration Test、E2E (Playwright)、E2E summary & screenshots 三個 job
- E2E 新增「未登入導向登入」「結帳運費試算」兩案；每案以 `about()` 撰寫說明、`snap()` 擷取關鍵步驟
- `tests/e2e/summary-reporter.js`、`tests/helpers/summary-reporter.mjs`：以相同格式將 E2E / Unit / Integration 結果寫入 run Summary；E2E 截圖發佈至 `e2e-screenshots` 分支（保留最近 20 次）
- `docs/github-action_截圖留存/`：GitHub Actions Summary 全頁截圖
- `DB_PATH` 環境變數：可指定資料庫檔案或 `:memory:`
- 綠界 ECPay AIO 金流串接：結帳後導向綠界付款頁面完成真實付款流程
- 新增 `src/utils/ecpay.js` 工具模組：CheckMacValue 簽章產生/驗證、ECPay 專用 URL 編碼、QueryTradeInfo API 查詢
- 新增 `GET /ecpay/payment/:orderId` 頁面路由：產生自動送出的 ECPay 付款表單
- 新增 `POST /api/orders/:id/check-payment` API：透過 QueryTradeInfo API 主動查詢付款狀態（取代本地端無法接收的 Server Notify）
- 訂單新增 `merchant_trade_no` 欄位：對應綠界 MerchantTradeNo，由 order_no 去除連字號產生

### Changed
- CI 觸發：push 僅於 `main`，其他分支經 pull_request 觸發；PR 有新推送時取消舊 run，避免一次推送跑兩個 run
- 原有 API 測試移至 `tests/unit/`，改用暫存 SQLite，不再寫入專案的 `database.sqlite`
- 購物車頁不再顯示寫死的運費（原滿 500 免運 / 150 元），改為結帳時計算
- 結帳頁面（checkout.js）：送出訂單後導向綠界付款頁面，不再直接跳轉訂單詳情
- 訂單詳情頁面（order-detail.ejs / order-detail.js）：原「付款成功/失敗」模擬按鈕改為「查詢付款狀態」與「前往付款」按鈕；從綠界導回時自動觸發付款狀態查詢

## [1.0.0] - 2026-04-12

### 新增
- 使用者註冊、登入、個人資料 API
- 商品列表與詳情 API（公開）
- 購物車 CRUD API（雙模式認證：JWT / X-Session-Id）
- 訂單建立、查詢、模擬付款 API
- 後台商品管理 API（CRUD）
- 後台訂單查詢 API（含狀態篩選）
- EJS 前台頁面（首頁、商品詳情、購物車、結帳、訂單）
- EJS 後台頁面（商品管理、訂單管理）
- SQLite 資料庫自動初始化與種子資料
- Vitest 測試套件（6 個測試檔案，循序執行）
- Swagger/OpenAPI 文件生成
- Tailwind CSS 樣式系統
- 專案文件結構建立
