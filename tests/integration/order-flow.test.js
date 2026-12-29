/**
 * Integration Test：會員 → 商品 → 購物車 → 建立訂單（含配送）
 *
 * 由 vitest.integration.config.js 設定 DB_PATH=':memory:'，
 * 使用記憶體 SQLite，不會讀寫專案的 database.sqlite。
 * 每個測試建立自己的會員、商品與資料，並於 afterEach 清除。
 */
const request = require('supertest');
const { v4: uuidv4 } = require('uuid');
const app = require('../../app');
const db = require('../../src/database');

function expectApiShape(body) {
  expect(body).toHaveProperty('data');
  expect(body).toHaveProperty('error');
  expect(body).toHaveProperty('message');
  expect(typeof body.message).toBe('string');
}

function createProduct({ price, stock }) {
  const id = uuidv4();
  db.prepare(
    'INSERT INTO products (id, name, description, price, stock, image_url) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, `整合測試商品-${id.slice(0, 8)}`, 'integration test product', price, stock, null);
  return id;
}

function getStock(productId) {
  return db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock;
}

function countOrders(userId) {
  return db.prepare('SELECT COUNT(*) AS c FROM orders WHERE user_id = ?').get(userId).c;
}

function countOrderItemsOfUser(userId) {
  return db.prepare(
    'SELECT COUNT(*) AS c FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)'
  ).get(userId).c;
}

function countCart(userId) {
  return db.prepare('SELECT COUNT(*) AS c FROM cart_items WHERE user_id = ?').get(userId).c;
}

const recipient = {
  recipientName: '整合測試收件人',
  recipientEmail: 'integration@example.com',
  recipientAddress: '台北市中正區測試路 1 號',
};

describe('Integration：建立訂單流程', () => {
  let ctx;

  beforeEach(async () => {
    ctx = { productIds: [], triggers: [] };
    const email = `it-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
    const password = 'password123';

    const registerRes = await request(app)
      .post('/api/auth/register')
      .send({ email, password, name: '整合測試會員' });
    expect(registerRes.status).toBe(201);

    // 以登入取得 token，驗證登入流程
    const loginRes = await request(app).post('/api/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    expectApiShape(loginRes.body);
    expect(loginRes.body.error).toBeNull();

    ctx.token = loginRes.body.data.token;
    ctx.userId = loginRes.body.data.user.id;
  });

  afterEach(() => {
    for (const name of ctx.triggers) db.exec(`DROP TRIGGER IF EXISTS ${name}`);
    const cleanup = db.transaction(() => {
      db.prepare('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)').run(ctx.userId);
      db.prepare('DELETE FROM orders WHERE user_id = ?').run(ctx.userId);
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(ctx.userId);
      for (const id of ctx.productIds) {
        db.prepare('DELETE FROM cart_items WHERE product_id = ?').run(id);
        db.prepare('DELETE FROM products WHERE id = ?').run(id);
      }
      db.prepare('DELETE FROM users WHERE id = ?').run(ctx.userId);
    });
    cleanup();
  });

  function auth(req) {
    return req.set('Authorization', `Bearer ${ctx.token}`);
  }

  async function addToCart(productId, quantity) {
    const res = await auth(request(app).post('/api/cart')).send({ productId, quantity });
    expect([200, 201]).toContain(res.status);
    return res;
  }

  function newProduct(opts) {
    const id = createProduct(opts);
    ctx.productIds.push(id);
    return id;
  }

  it('完整流程：取得商品 → 加入購物車 → 建立宅配訂單（偏遠 + 急件）', async () => {
    // 取得商品資料（種子商品）
    const productsRes = await request(app).get('/api/products');
    expect(productsRes.status).toBe(200);
    expectApiShape(productsRes.body);
    const seedProduct = productsRes.body.data.products.find((p) => p.price < 1500 && p.stock >= 1);
    expect(seedProduct).toBeTruthy();

    const detailRes = await request(app).get(`/api/products/${seedProduct.id}`);
    expect(detailRes.status).toBe(200);
    const stockBefore = detailRes.body.data.stock;

    await addToCart(seedProduct.id, 1);

    const res = await auth(request(app).post('/api/orders')).send({
      ...recipient,
      shippingMethod: 'home',
      isRemoteArea: true,
      isUrgent: true,
    });

    // HTTP 狀態碼與回應格式
    expect(res.status).toBe(201);
    expectApiShape(res.body);
    expect(res.body.error).toBeNull();

    const subtotal = seedProduct.price;
    const expectedShipping = 120 + 200 + 250;
    const order = res.body.data;
    expect(order.subtotal).toBe(subtotal);
    expect(order.shipping_fee).toBe(expectedShipping);
    expect(order.shipping_method).toBe('home');
    expect(order.is_remote_area).toBe(1);
    expect(order.is_urgent).toBe(1);
    expect(order.total_amount).toBe(subtotal + expectedShipping);
    expect(order.status).toBe('pending');
    expect(order.shipping).toMatchObject({
      baseFee: 120, remoteSurcharge: 200, urgentSurcharge: 250, shippingFee: expectedShipping,
    });

    // 訂單寫入 DB
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    expect(row).toMatchObject({
      user_id: ctx.userId,
      recipient_name: recipient.recipientName,
      recipient_email: recipient.recipientEmail,
      recipient_address: recipient.recipientAddress,
      subtotal,
      shipping_fee: expectedShipping,
      shipping_method: 'home',
      is_remote_area: 1,
      is_urgent: 1,
      total_amount: subtotal + expectedShipping,
      status: 'pending',
    });

    // 訂單品項快照寫入
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      product_id: seedProduct.id,
      product_name: seedProduct.name,
      product_price: seedProduct.price,
      quantity: 1,
    });

    // 庫存扣除
    expect(getStock(seedProduct.id)).toBe(stockBefore - 1);
    // 購物車清空
    expect(countCart(ctx.userId)).toBe(0);
    const cartRes = await auth(request(app).get('/api/cart'));
    expect(cartRes.body.data.items).toHaveLength(0);

    // 還原種子商品庫存，避免影響其他測試
    db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stockBefore, seedProduct.id);
  });

  it('多品項、小計滿 1,500 元的超商訂單：免基本運費，庫存逐項扣除', async () => {
    const a = newProduct({ price: 800, stock: 10 });
    const b = newProduct({ price: 350, stock: 5 });
    await addToCart(a, 1);
    await addToCart(b, 2); // 小計 800 + 700 = 1500

    const res = await auth(request(app).post('/api/orders')).send({ ...recipient, shippingMethod: 'cvs' });

    expect(res.status).toBe(201);
    expect(res.body.data.subtotal).toBe(1500);
    expect(res.body.data.shipping_fee).toBe(0);
    expect(res.body.data.total_amount).toBe(1500);
    expect(res.body.data.items).toHaveLength(2);
    expect(getStock(a)).toBe(9);
    expect(getStock(b)).toBe(3);
    expect(countOrderItemsOfUser(ctx.userId)).toBe(2);
    expect(countCart(ctx.userId)).toBe(0);
  });

  it('小計 1,499 元的超商訂單收取 60 元運費', async () => {
    const p = newProduct({ price: 1499, stock: 3 });
    await addToCart(p, 1);

    const res = await auth(request(app).post('/api/orders')).send({ ...recipient, shippingMethod: 'cvs' });

    expect(res.status).toBe(201);
    expect(res.body.data.shipping_fee).toBe(60);
    expect(res.body.data.total_amount).toBe(1559);
  });

  it('滿額免運但選擇偏遠地區：只收附加費', async () => {
    const p = newProduct({ price: 2000, stock: 3 });
    await addToCart(p, 1);

    const res = await auth(request(app).post('/api/orders')).send({ ...recipient, shippingMethod: 'home', isRemoteArea: true });

    expect(res.status).toBe(201);
    expect(res.body.data.shipping_fee).toBe(200);
    expect(res.body.data.total_amount).toBe(2200);
  });

  it('失敗：庫存不足時回傳 400，不建立訂單、不扣庫存、保留購物車', async () => {
    const p = newProduct({ price: 500, stock: 5 });
    await addToCart(p, 3);
    // 加入購物車後庫存被他人買走
    db.prepare('UPDATE products SET stock = 1 WHERE id = ?').run(p);

    const res = await auth(request(app).post('/api/orders')).send({ ...recipient, shippingMethod: 'home' });

    expect(res.status).toBe(400);
    expectApiShape(res.body);
    expect(res.body.data).toBeNull();
    expect(res.body.error).toBe('STOCK_INSUFFICIENT');
    expect(countOrders(ctx.userId)).toBe(0);
    expect(countOrderItemsOfUser(ctx.userId)).toBe(0);
    expect(getStock(p)).toBe(1);
    expect(countCart(ctx.userId)).toBe(1);
  });

  it('失敗：配送方式不合法時回傳 400，不建立訂單、不扣庫存', async () => {
    const p = newProduct({ price: 500, stock: 5 });
    await addToCart(p, 2);

    const res = await auth(request(app).post('/api/orders')).send({ ...recipient, shippingMethod: 'drone' });

    expect(res.status).toBe(400);
    expect(res.body.data).toBeNull();
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(countOrders(ctx.userId)).toBe(0);
    expect(getStock(p)).toBe(5);
    expect(countCart(ctx.userId)).toBe(1);
  });

  it('失敗：交易中途寫入品項出錯時整筆 rollback，不留下不完整訂單、不錯誤扣庫存', async () => {
    const ok = newProduct({ price: 300, stock: 10 });
    const broken = newProduct({ price: 400, stock: 10 });
    await addToCart(ok, 2);
    await addToCart(broken, 1);

    // 模擬寫入第二個品項時發生資料庫錯誤
    const trigger = `fail_order_item_${broken.replace(/-/g, '')}`;
    db.exec(`
      CREATE TRIGGER ${trigger} BEFORE INSERT ON order_items
      WHEN NEW.product_id = '${broken}'
      BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;
    `);
    ctx.triggers.push(trigger);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await auth(request(app).post('/api/orders')).send({ ...recipient, shippingMethod: 'home' });
    errorSpy.mockRestore();

    expect(res.status).toBe(500);
    expectApiShape(res.body);
    expect(res.body.data).toBeNull();
    expect(countOrders(ctx.userId)).toBe(0);
    expect(countOrderItemsOfUser(ctx.userId)).toBe(0);
    expect(getStock(ok)).toBe(10);
    expect(getStock(broken)).toBe(10);
    expect(countCart(ctx.userId)).toBe(2);
  });

  it('未登入無法建立訂單', async () => {
    const res = await request(app).post('/api/orders').send({ ...recipient, shippingMethod: 'home' });
    expect(res.status).toBe(401);
    expectApiShape(res.body);
    expect(res.body.data).toBeNull();
  });

  it('運費試算 API 與建立訂單使用相同規則', async () => {
    const res = await request(app)
      .get('/api/shipping/quote')
      .query({ subtotal: 1499, shippingMethod: 'home', isRemoteArea: true, isUrgent: false });
    expect(res.status).toBe(200);
    expectApiShape(res.body);
    expect(res.body.data).toMatchObject({ baseFee: 120, remoteSurcharge: 200, shippingFee: 320, total: 1819 });

    const bad = await request(app).get('/api/shipping/quote').query({ subtotal: -1 });
    expect(bad.status).toBe(400);
    expect(bad.body.data).toBeNull();
  });
});
