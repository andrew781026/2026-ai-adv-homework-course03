// @ts-check
/**
 * E2E：登入 → 加入購物車 → 結帳（選擇配送）→ 綠界測試環境網路 ATM（台灣土地銀行）付款 → 返回商店 → 已付款
 *
 * 需先啟動專案（npm run start），本測試不會自行啟動伺服器。
 * 帳號密碼可用 E2E_EMAIL / E2E_PASSWORD 覆寫，預設為種子管理員帳號。
 */
const path = require('path');
const { test, expect } = require('@playwright/test');

const EMAIL = process.env.E2E_EMAIL || 'admin@hexschool.com';
const PASSWORD = process.env.E2E_PASSWORD || '12345678';
const SCREENSHOT_DIR = path.join(__dirname, 'screenshots');

test.describe('結帳與綠界網路 ATM 付款', () => {
  test('建立訂單並以台灣土地銀行網路 ATM 付款成功', async ({ page }) => {
    const shot = (name) => page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: true });

    // 1. 登入花卉電商
    await test.step('登入', async () => {
      await page.goto('/login');
      await page.getByPlaceholder('請輸入 Email').fill(EMAIL);
      await page.getByPlaceholder('請輸入密碼').fill(PASSWORD);
      await page.locator('form').getByRole('button', { name: '登入', exact: true }).click();
      await page.waitForURL((url) => url.pathname === '/');
    });

    const token = await page.evaluate(() => localStorage.getItem('flower_token'));
    expect(token, '登入後應取得 JWT').toBeTruthy();
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 清空既有購物車，確保金額可預期
    const cartRes = await page.request.get('/api/cart', { headers: authHeaders });
    for (const item of (await cartRes.json()).data.items) {
      await page.request.delete(`/api/cart/${item.id}`, { headers: authHeaders });
    }

    // 2. 選擇商品並加入購物車（挑一個有庫存、小計未達免運門檻的商品）
    const productsRes = await page.request.get('/api/products?limit=100');
    const products = (await productsRes.json()).data.products;
    const product = products.find((p) => p.stock > 0 && p.price < 1500);
    expect(product, '需要至少一個有庫存且單價 < 1,500 的商品').toBeTruthy();

    await test.step('加入購物車', async () => {
      await page.goto(`/products/${product.id}`);
      await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByText('已加入購物車')).toBeVisible();
    });

    // 3. 進入結帳頁面
    await test.step('前往結帳', async () => {
      await page.goto('/cart');
      await page.getByTestId('go-checkout').click();
      await page.waitForURL('**/checkout');
    });

    // 4. 填寫配送方式與結帳資料
    const expectedShippingFee = 120 + 250; // 宅配 + 當日急件
    const expectedTotal = product.price + expectedShippingFee;
    await test.step('填寫結帳資料與配送方式', async () => {
      await page.getByTestId('recipient-name').fill('E2E 測試收件人');
      await page.getByTestId('recipient-email').fill('e2e@example.com');
      await page.getByTestId('recipient-address').fill('台北市中正區測試路 100 號');
      await page.getByTestId('shipping-method-home').check();
      await page.getByTestId('shipping-urgent').check();
      await expect(page.getByTestId('shipping-fee')).toHaveText(`NT$ ${expectedShippingFee.toLocaleString()}`);
      await expect(page.getByTestId('order-total')).toHaveText(`NT$ ${expectedTotal.toLocaleString()}`);
      await shot('01-checkout.png');
    });

    // 5. 建立訂單 → 6. 前往綠界測試環境
    let orderId;
    await test.step('建立訂單並前往綠界', async () => {
      // 建立訂單後前端會導向 /ecpay/payment/:orderId，再自動 POST 至綠界
      const [paymentReq] = await Promise.all([
        page.waitForRequest((r) => /\/ecpay\/payment\/[0-9a-f-]+$/.test(r.url())),
        page.getByTestId('submit-order').click(),
      ]);
      orderId = paymentReq.url().split('/').pop();

      const orderRes = await page.request.get(`/api/orders/${orderId}`, { headers: authHeaders });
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

    // 7~10. 網路 ATM → 台灣土地銀行 → 前往付款 → 關閉提示視窗
    await test.step('選擇網路 ATM 與台灣土地銀行', async () => {
      await page.locator('#liWebATM').click();
      const bankSelect = page.locator('#selWebATMBank');
      await expect(bankSelect).toBeVisible();
      await bankSelect.selectOption({ label: '台灣土地銀行' });
      await page.locator('#WebATMPaySubmit').click();
      await page.getByRole('button', { name: '關閉' }).click();
    });

    // 11. 在土地銀行測試頁面點擊 Save
    await test.step('土地銀行模擬頁 Save', async () => {
      await page.waitForURL(/MockMPPost\/LandWebAtm/);
      await page.getByRole('button', { name: 'Save' }).click();
    });

    // 12. 等待綠界顯示付款成功
    await test.step('綠界付款成功', async () => {
      await page.waitForURL(/webatm\/result/);
      await expect(page.getByText('付款成功')).toBeVisible();
      await shot('02-ecpay-success.png');
    });

    // 13. 返回商店 → 14. 訂單顯示已付款
    await test.step('返回商店並確認已付款', async () => {
      await page.getByRole('link', { name: '返回商店' }).click();
      await page.waitForURL(new RegExp(`/orders/${orderId}`));
      const status = page.getByTestId('order-status');
      await expect(status).toHaveText('已付款', { timeout: 60_000 });
      await expect(status).toHaveAttribute('data-status', 'paid');
      await expect(page.getByTestId('order-total')).toHaveText(`NT$ ${expectedTotal.toLocaleString()}`);
      await shot('03-order-paid.png');
    });

    // 15. 以 API 驗證訂單狀態為 paid
    const detailRes = await page.request.get(`/api/orders/${orderId}`, { headers: authHeaders });
    expect(detailRes.ok()).toBeTruthy();
    const detail = (await detailRes.json()).data;
    expect(detail.status).toBe('paid');
    expect(detail.total_amount).toBe(expectedTotal);
    expect(detail.shipping_fee).toBe(expectedShippingFee);
  });
});
