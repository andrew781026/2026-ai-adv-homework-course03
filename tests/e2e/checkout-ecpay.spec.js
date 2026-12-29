// @ts-check
/**
 * E2E：結帳運費與綠界網路 ATM 付款
 *
 * 需先啟動專案（npm run start），本測試不會自行啟動伺服器。
 * 帳號密碼可用 E2E_EMAIL / E2E_PASSWORD 覆寫，預設為種子管理員帳號。
 *
 * 每個測試以 about() 寫下說明，關鍵步驟以 snap() 截圖；
 * summary-reporter 會把說明、截圖與結果整理成 tests/e2e/summary/README.md。
 */
const path = require('path');
const { test, expect } = require('@playwright/test');

const EMAIL = process.env.E2E_EMAIL || 'admin@hexschool.com';
const PASSWORD = process.env.E2E_PASSWORD || '12345678';
const SCREENSHOT_DIR = path.join(__dirname, 'screenshots');

/** 寫下測試說明，顯示在 summary 表格中 */
function about(description) {
  test.info().annotations.push({ type: 'description', description });
}

/** 關鍵步驟截圖：附加到報告（summary 的「關鍵步驟」連結），並另存一份到 tests/e2e/screenshots/ */
async function snap(page, name) {
  const info = test.info();
  const index = info.attachments.filter((a) => a.contentType === 'image/png').length + 1;
  const slug = info.title.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40);
  const body = await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${slug}-${String(index).padStart(2, '0')}-${name}.png`),
    fullPage: true,
  });
  await info.attach(name, { body, contentType: 'image/png' });
}

async function login(page) {
  await page.goto('/login');
  await page.getByPlaceholder('請輸入 Email').fill(EMAIL);
  await page.getByPlaceholder('請輸入密碼').fill(PASSWORD);
  await page.locator('form').getByRole('button', { name: '登入', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('button', { name: '登出' })).toBeVisible();

  const token = await page.evaluate(() => localStorage.getItem('flower_token'));
  expect(token, '登入後應取得 JWT').toBeTruthy();
  return { Authorization: `Bearer ${token}` };
}

async function clearCart(page, headers) {
  const res = await page.request.get('/api/cart', { headers });
  for (const item of (await res.json()).data.items) {
    await page.request.delete(`/api/cart/${item.id}`, { headers });
  }
}

async function findProduct(page, predicate, message) {
  const res = await page.request.get('/api/products?limit=100');
  const product = (await res.json()).data.products.find(predicate);
  expect(product, message).toBeTruthy();
  return product;
}

async function addToCart(page, headers, productId, quantity) {
  const res = await page.request.post('/api/cart', { headers, data: { productId, quantity } });
  expect(res.ok()).toBeTruthy();
}

const money = (n) => `NT$ ${n.toLocaleString()}`;

test.describe('結帳與綠界網路 ATM 付款', () => {
  test('未登入進入結帳頁會被導向登入，登入後回到結帳頁', async ({ page }) => {
    about('反面：未登入直接開啟 /checkout 會導向 /login?redirect=/checkout；正面：登入成功後依 redirect 回到結帳頁。');

    await page.goto('/checkout');
    await page.waitForURL(/\/login\?redirect=%2Fcheckout/);
    await expect(page.locator('form').getByRole('button', { name: '登入', exact: true })).toBeVisible();
    await snap(page, '被導向登入頁');

    await page.getByPlaceholder('請輸入 Email').fill(EMAIL);
    await page.getByPlaceholder('請輸入密碼').fill(PASSWORD);
    await page.locator('form').getByRole('button', { name: '登入', exact: true }).click();
    // 購物車為空時結帳頁會再導向 /cart，兩者皆代表已依 redirect 離開登入頁
    await page.waitForURL((url) => ['/checkout', '/cart'].includes(url.pathname));
    await expect(page.getByRole('button', { name: '登出' })).toBeVisible();
  });

  test('結帳頁依配送方式、偏遠地區、當日急件與滿額門檻即時計算運費', async ({ page }) => {
    about(
      '正面：小計未滿 1,500 時宅配 120、超商 60，勾選偏遠 +200、急件 +250；' +
        '小計達 1,500 時基本運費顯示「免運」但附加費照收。金額來自 /api/shipping/quote，與建立訂單同一套規則。'
    );

    const headers = await login(page);
    await clearCart(page, headers);
    const cheap = await findProduct(page, (p) => p.stock > 0 && p.price < 1500, '需要單價 < 1,500 且有庫存的商品');
    await addToCart(page, headers, cheap.id, 1);

    await page.goto('/checkout');
    await expect(page.getByTestId('submit-order')).toBeVisible();
    await expect(page.getByTestId('shipping-fee')).toHaveText(money(120));
    await expect(page.getByTestId('order-total')).toHaveText(money(cheap.price + 120));

    await page.getByTestId('shipping-method-cvs').check();
    await expect(page.getByTestId('shipping-fee')).toHaveText(money(60));
    await snap(page, '超商取貨 60 元');

    await page.getByTestId('shipping-remote').check();
    await page.getByTestId('shipping-urgent').check();
    await expect(page.getByTestId('shipping-fee')).toHaveText(money(60 + 200 + 250));
    await expect(page.getByTestId('order-total')).toHaveText(money(cheap.price + 510));
    await snap(page, '超商加偏遠與急件');

    // 調整數量讓小計 ≥ 1,500
    const quantity = Math.ceil(1500 / cheap.price);
    await clearCart(page, headers);
    await addToCart(page, headers, cheap.id, quantity);
    await page.reload();
    await page.getByTestId('shipping-method-home').check();
    await page.getByTestId('shipping-remote').check();
    await expect(page.getByTestId('shipping-base-fee')).toHaveText('免運');
    await expect(page.getByTestId('shipping-fee')).toHaveText(money(200));
    await expect(page.getByTestId('order-total')).toHaveText(money(cheap.price * quantity + 200));

    await clearCart(page, headers);
  });

  test('建立訂單並以台灣土地銀行網路 ATM 付款成功', async ({ page }) => {
    about(
      '正面：登入 → 商品頁加入購物車 → 結帳選宅配＋當日急件（運費 370）→ 建立訂單 → 綠界測試環境選「網路 ATM」「台灣土地銀行」→ ' +
        '前往付款、關閉提示 → 土地銀行測試頁 Save → 綠界顯示付款成功 → 返回商店，訂單顯示「已付款」且 API 狀態為 paid。'
    );

    const headers = await login(page);
    await clearCart(page, headers);
    const product = await findProduct(page, (p) => p.stock > 0 && p.price < 1500, '需要單價 < 1,500 且有庫存的商品');

    await test.step('商品頁加入購物車', async () => {
      await page.goto(`/products/${product.id}`);
      await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByText('已加入購物車')).toBeVisible();
      await snap(page, '加入購物車');
    });

    await test.step('購物車前往結帳', async () => {
      await page.goto('/cart');
      await expect(page.getByText(product.name)).toBeVisible();
      await page.getByTestId('go-checkout').click();
      await page.waitForURL('**/checkout');
    });

    const expectedShippingFee = 120 + 250; // 宅配 + 當日急件
    const expectedTotal = product.price + expectedShippingFee;
    await test.step('填寫結帳資料與配送方式', async () => {
      await page.getByTestId('recipient-name').fill('E2E 測試收件人');
      await page.getByTestId('recipient-email').fill('e2e@example.com');
      await page.getByTestId('recipient-address').fill('台北市中正區測試路 100 號');
      await page.getByTestId('shipping-method-home').check();
      await page.getByTestId('shipping-urgent').check();
      await expect(page.getByTestId('shipping-fee')).toHaveText(money(expectedShippingFee));
      await expect(page.getByTestId('order-total')).toHaveText(money(expectedTotal));
      await snap(page, '結帳資料與運費');
    });

    let orderId;
    await test.step('建立訂單並前往綠界', async () => {
      // 建立訂單後前端導向 /ecpay/payment/:orderId，再自動 POST 至綠界
      const [paymentReq] = await Promise.all([
        page.waitForRequest((r) => /\/ecpay\/payment\/[0-9a-f-]+$/.test(r.url())),
        page.getByTestId('submit-order').click(),
      ]);
      orderId = paymentReq.url().split('/').pop();

      const orderRes = await page.request.get(`/api/orders/${orderId}`, { headers });
      expect(orderRes.status()).toBe(200);
      const order = (await orderRes.json()).data;
      expect(order.status).toBe('pending');
      expect(order.shipping_method).toBe('home');
      expect(order.is_urgent).toBe(1);
      expect(order.shipping_fee).toBe(expectedShippingFee);
      expect(order.total_amount).toBe(expectedTotal);

      await page.waitForURL(/payment-stage\.ecpay\.com\.tw\/Cashier\/AioCheckOut/);
      await page.waitForLoadState('networkidle');
      await expect(page.getByText(`NT$${expectedTotal.toLocaleString()}`).first()).toBeVisible();
    });

    await test.step('選擇網路 ATM 與台灣土地銀行，前往付款並關閉提示', async () => {
      await page.locator('#liWebATM').click();
      const bankSelect = page.locator('#selWebATMBank');
      await expect(bankSelect).toBeVisible();
      await bankSelect.selectOption({ label: '台灣土地銀行' });
      await snap(page, '選擇台灣土地銀行');
      await page.locator('#WebATMPaySubmit').click();
      const close = page.getByRole('button', { name: '關閉' });
      await expect(close).toBeVisible();
      await close.click();
    });

    await test.step('土地銀行測試頁 Save', async () => {
      await page.waitForURL(/MockMPPost\/LandWebAtm/);
      await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
      await snap(page, '土地銀行測試頁');
      await page.getByRole('button', { name: 'Save' }).click();
    });

    await test.step('綠界付款成功', async () => {
      await page.waitForURL(/webatm\/result/);
      await expect(page.getByText('付款成功')).toBeVisible();
      await snap(page, '綠界付款成功');
    });

    await test.step('返回商店並確認已付款', async () => {
      await page.getByRole('link', { name: '返回商店' }).click();
      await page.waitForURL(new RegExp(`/orders/${orderId}`));
      const status = page.getByTestId('order-status');
      await expect(status).toHaveText('已付款', { timeout: 60_000 });
      await expect(status).toHaveAttribute('data-status', 'paid');
      await expect(page.getByTestId('order-total')).toHaveText(money(expectedTotal));
      await snap(page, '返回商店已付款');
    });

    const detailRes = await page.request.get(`/api/orders/${orderId}`, { headers });
    expect(detailRes.ok()).toBeTruthy();
    const detail = (await detailRes.json()).data;
    expect(detail.status).toBe('paid');
    expect(detail.total_amount).toBe(expectedTotal);
    expect(detail.shipping_fee).toBe(expectedShippingFee);
  });
});
