# 測試規範與指南

## 分層與工具

| 層級 | 目錄 | 工具 | 指令 | 資料庫 |
|------|------|------|------|--------|
| Unit | `tests/unit/` | Vitest（+ supertest） | `npm run test:unit` | 每次執行建立暫存 SQLite（`os.tmpdir()`），結束後刪除 |
| Integration | `tests/integration/` | Vitest + supertest | `npm run test:integration` | `DB_PATH=:memory:` 記憶體 SQLite |
| E2E | `tests/e2e/` | Playwright | `npm run test:e2e` | 使用**已啟動**的伺服器（預設 http://localhost:3001）與其資料庫 |

`npm run test` = Unit + Integration（CI 的「Unit & Integration Test」job；CI 另有 E2E job）。

**任何測試都不會讀寫專案的 `database.sqlite`**：`src/database.js` 讀取 `DB_PATH`，由 Vitest 設定檔注入。

## 設定檔

### `vitest.unit.config.mjs`

- `include: tests/unit/**/*.test.js`
- `fileParallelism: false`：API 測試共用同一暫存資料庫，循序執行
- `globalSetup: tests/helpers/global-setup.js`：測試前後刪除暫存資料庫（含 `-wal`、`-shm`）
- `env`：`NODE_ENV=test`、`DB_PATH=<暫存檔>`、`JWT_SECRET`（未設定時使用測試用預設值，CI 無需 `.env`）

### `vitest.integration.config.mjs`

- `include: tests/integration/**/*.test.js`
- `env.DB_PATH = ':memory:'`：每個測試檔各自擁有一個全新的記憶體資料庫（含種子資料）

### `playwright.config.js`

- `baseURL`：`E2E_BASE_URL` 或 `http://localhost:3001`
- **不設定 `webServer`**：請先 `npm run start`
- `workers: 1`、`timeout: 180s`（綠界測試環境較慢）
- `screenshot: { mode: 'on', fullPage: true }`：每個測試都保留最終畫面；video / trace 僅失敗時保留，皆位於 `test-results/`
- reporter：`list`、`html`（`playwright-report/`）、`./tests/e2e/summary-reporter.js`（`tests/e2e/summary/`）

## 測試檔案表

| 檔案 | 範圍 |
|------|------|
| `tests/helpers/setup.js` | 輔助：`getAdminToken()`、`registerUser()`，匯出 `app`、`request` |
| `tests/helpers/global-setup.js` | Unit 暫存資料庫清理 |
| `tests/helpers/summary-reporter.mjs` | Vitest reporter，輸出 `summary/<SUMMARY_NAME>.md`（CI run Summary） |
| `tests/e2e/summary-reporter.js` | Playwright reporter，輸出含截圖的 `tests/e2e/summary/README.md` / `TEXT.md` |
| `tests/unit/shipping.test.js` | Shipping 模組：宅配、超商、1,499 / 1,500 門檻、偏遠、急件、多項附加費、滿額免運 + 附加費、非法輸入 |
| `tests/unit/auth.test.js` | 註冊、登入、重複 email、個人資料 |
| `tests/unit/products.test.js` | 商品列表、分頁、詳情、404 |
| `tests/unit/cart.test.js` | 購物車 CRUD、訪客 vs 登入 |
| `tests/unit/orders.test.js` | 建立訂單、空購物車、未登入、列表、詳情、不存在的訂單 404（`PATCH /api/orders/:id/pay` 目前無測試） |
| `tests/unit/adminProducts.test.js` | 後台商品 CRUD、權限 |
| `tests/unit/adminOrders.test.js` | 後台訂單列表、詳情、篩選 |
| `tests/integration/order-flow.test.js` | 登入 → 取得商品 → 加入購物車 → 建立含配送資訊的訂單；驗證狀態碼與格式、orders / order_items 寫入、運費、總額、庫存扣除、購物車清空；失敗情境（庫存不足、配送方式不合法、交易中途錯誤 rollback）不留訂單、不扣庫存 |
| `tests/e2e/checkout-ecpay.spec.js` | 3 案：① 未登入開 `/checkout` 導向登入、登入後依 redirect 返回；② 結帳頁依配送方式 / 偏遠 / 急件 / 滿額門檻即時計算運費；③ 登入 → 加入購物車 → 結帳（宅配 + 急件）→ 綠界網路 ATM → 台灣土地銀行 → Save → 付款成功 → 返回商店 → 「已付款」/ `paid` |

## Integration Test 資料隔離

- `beforeEach`：註冊並登入一個唯一的測試會員
- 需要特定價格或庫存時以 `createProduct()` 直接寫入測試專用商品
- `afterEach`：刪除該會員的 order_items、orders、cart_items、測試商品、會員本身，並移除測試建立的 trigger
- rollback 測試以 SQLite `TRIGGER ... RAISE(ABORT)` 讓第二筆 `order_items` 寫入失敗，驗證整筆交易回滾

## E2E Test

```bash
npm run start                       # 另開終端機，確保 http://localhost:3001 可用
npx playwright install chromium     # 首次執行
npm run test:e2e
```

- 可用 `E2E_BASE_URL`、`E2E_EMAIL`、`E2E_PASSWORD` 覆寫
- 運費試算與付款兩案開始時會清空登入帳號的購物車，並挑選一個有庫存且單價 < 1,500 的商品
- 每個測試以 `about()` 撰寫說明、以 `snap(page, 名稱)` 擷取關鍵步驟；`screenshot: on` 另保留每個測試的最終畫面
- 截圖另存於 `tests/e2e/screenshots/<測試名稱>-NN-<步驟>.png`，summary 輸出於 `tests/e2e/summary/`（皆已 gitignore）
- 綠界導回 `/orders/:id?payment=pending` 後，頁面呼叫 `POST /api/orders/:id/check-payment`（QueryTradeInfo）更新為 `paid`

## Postman Collection

```bash
npm run postman   # = npm run openapi && node scripts/generate-postman.js
```

- 輸出 `postman/flower-shop.postman_collection.json`（已 gitignore）
- 變數：`baseUrl`（預設 `http://localhost:3001`）、`token`、`sessionId`
- Collection 層級 Bearer `{{token}}`；公開 API 為 `noauth`；購物車 API 另帶 `X-Session-Id: {{sessionId}}`
- 「登入」「註冊」的 test script 會自動 `pm.collectionVariables.set('token', ...)`

## CI（GitHub Actions）

`.github/workflows/test.yml`（push 到 main、pull_request、手動觸發；ubuntu-latest + Node 22）共三個 job。PR 上有新推送時會取消舊 run，避免重複執行：

| Job | 內容 |
|-----|------|
| Unit & Integration Test | `npm run test:unit`、`npm run test:integration` 兩個步驟（作業要求的部分，不需啟動服務） |
| E2E (Playwright) | 安裝 chromium → 背景啟動 `node server.js`（:3001）→ `npm run test:e2e`；上傳 `e2e-summary`、`playwright-report`（含 server.log）artifacts |
| E2E summary & screenshots | 把截圖推到 orphan 分支 `e2e-screenshots`（`runs/<run id>-<attempt>/`，保留最近 20 次），再把 E2E 表格寫入 run Summary；fork PR 無法 push 時改用無圖版 |

### Run Summary

**E2E**：`tests/e2e/summary-reporter.js`（Playwright reporter）輸出 `tests/e2e/summary/README.md`——一行總計，每個 spec 一張表：結果、測試名稱與說明（`about()`）、關鍵步驟連結（`snap()`）、耗時、最終畫面縮圖。`E2E_SCREENSHOT_BASE_URL` 未設定時圖片為相對路徑，可直接在本機預覽。

**Unit / Integration**：

- `tests/helpers/summary-reporter.mjs`（Vitest 自訂 reporter）把結果寫成 `summary/<SUMMARY_NAME>.md`，格式與 E2E summary 相同：標題、一行總計，每個測試檔一張表（狀態、測試名稱與說明、耗時；失敗附錯誤第一行），僅少截圖欄。測試內可設 `task.meta.description` 補充說明
- workflow 最後一步把 Unit、Integration 的 summary 寫入 `$GITHUB_STEP_SUMMARY`；Unit 失敗時 Integration 仍會執行
- 本機預覽：`SUMMARY_NAME=unit npm run test:unit -- --reporter=default --reporter=./tests/helpers/summary-reporter.mjs`（`summary/` 已 gitignore）

## 撰寫新測試

- 純函式 / 模組 → `tests/unit/`，直接 `require` 模組測試
- 跨路由與資料庫 → `tests/integration/`，自行建立與清除資料，勿依賴其他檔案
- 瀏覽器流程 → `tests/e2e/*.spec.js`，元素優先使用 `data-testid`

```javascript
const { app, request, registerUser } = require('../helpers/setup');

describe('Your Feature', () => {
  let token;
  beforeAll(async () => {
    ({ token } = await registerUser());
  });

  it('should return data successfully', async () => {
    const res = await request(app).get('/api/your-endpoint').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.error).toBeNull();
  });
});
```

## 常見陷阱

1. **Unit API 測試共用暫存資料庫**：同一次執行內資料會累積，請使用唯一 email / 名稱（`registerUser()` 已自動處理）。
2. **bcrypt 速度**：`NODE_ENV=test` 讓種子管理員使用 1 round；`register` 端點固定 10 rounds。
3. **E2E 依賴外部服務**：綠界 staging 偶有延遲或改版，失敗時先看 `test-results/` 的 trace。
4. **E2E 會實際扣庫存並建立訂單**：作用於伺服器使用的資料庫，請勿對正式環境執行。
