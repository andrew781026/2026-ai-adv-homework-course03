const {
  calculateShipping,
  normalizeShippingInput,
  FREE_SHIPPING_THRESHOLD,
} = require('../../src/utils/shipping');

describe('Shipping 模組 - calculateShipping', () => {
  it('宅配基本運費為 120 元', () => {
    const r = calculateShipping({ subtotal: 1000, shippingMethod: 'home' });
    expect(r.baseFee).toBe(120);
    expect(r.shippingFee).toBe(120);
    expect(r.total).toBe(1120);
    expect(r.freeShipping).toBe(false);
  });

  it('未指定配送方式時預設為宅配', () => {
    const r = calculateShipping({ subtotal: 1000 });
    expect(r.shippingMethod).toBe('home');
    expect(r.shippingFee).toBe(120);
  });

  it('超商取貨費用為 60 元', () => {
    const r = calculateShipping({ subtotal: 1000, shippingMethod: 'cvs' });
    expect(r.baseFee).toBe(60);
    expect(r.shippingFee).toBe(60);
    expect(r.total).toBe(1060);
  });

  it('商品小計 1,499 元仍需支付基本運費', () => {
    const home = calculateShipping({ subtotal: 1499, shippingMethod: 'home' });
    const cvs = calculateShipping({ subtotal: 1499, shippingMethod: 'cvs' });
    expect(home.freeShipping).toBe(false);
    expect(home.shippingFee).toBe(120);
    expect(home.total).toBe(1619);
    expect(cvs.shippingFee).toBe(60);
    expect(cvs.total).toBe(1559);
  });

  it('商品小計 1,500 元免基本運費', () => {
    expect(FREE_SHIPPING_THRESHOLD).toBe(1500);
    const home = calculateShipping({ subtotal: 1500, shippingMethod: 'home' });
    const cvs = calculateShipping({ subtotal: 1500, shippingMethod: 'cvs' });
    expect(home.freeShipping).toBe(true);
    expect(home.baseFee).toBe(0);
    expect(home.shippingFee).toBe(0);
    expect(home.total).toBe(1500);
    expect(cvs.shippingFee).toBe(0);
  });

  it('偏遠地區加收 200 元', () => {
    const r = calculateShipping({ subtotal: 1000, shippingMethod: 'home', isRemoteArea: true });
    expect(r.remoteSurcharge).toBe(200);
    expect(r.shippingFee).toBe(320);
    expect(r.total).toBe(1320);
  });

  it('當日急件加收 250 元', () => {
    const r = calculateShipping({ subtotal: 1000, shippingMethod: 'cvs', isUrgent: true });
    expect(r.urgentSurcharge).toBe(250);
    expect(r.shippingFee).toBe(310);
    expect(r.total).toBe(1310);
  });

  it('偏遠地區與當日急件同時成立時兩者皆加收', () => {
    const r = calculateShipping({ subtotal: 1000, shippingMethod: 'home', isRemoteArea: true, isUrgent: true });
    expect(r.baseFee).toBe(120);
    expect(r.remoteSurcharge).toBe(200);
    expect(r.urgentSurcharge).toBe(250);
    expect(r.shippingFee).toBe(570);
    expect(r.total).toBe(1570);
  });

  it('滿額免運時附加費仍照收', () => {
    const r = calculateShipping({ subtotal: 2000, shippingMethod: 'home', isRemoteArea: true, isUrgent: true });
    expect(r.freeShipping).toBe(true);
    expect(r.baseFee).toBe(0);
    expect(r.shippingFee).toBe(450);
    expect(r.total).toBe(2450);

    const remoteOnly = calculateShipping({ subtotal: 1500, shippingMethod: 'cvs', isRemoteArea: true });
    expect(remoteOnly.shippingFee).toBe(200);
  });

  it('不合法的配送方式會拋出錯誤', () => {
    expect(() => calculateShipping({ subtotal: 1000, shippingMethod: 'drone' })).toThrow(TypeError);
  });

  it.each([-1, 10.5, '1000', NaN, undefined])('不合法的小計 %s 會拋出錯誤', (subtotal) => {
    expect(() => calculateShipping({ subtotal, shippingMethod: 'home' })).toThrow(TypeError);
  });
});

describe('Shipping 模組 - normalizeShippingInput', () => {
  it('空輸入使用預設值', () => {
    expect(normalizeShippingInput({})).toEqual({
      error: null,
      value: { shippingMethod: 'home', isRemoteArea: false, isUrgent: false },
    });
  });

  it('接受字串形式的布林值', () => {
    const r = normalizeShippingInput({ shippingMethod: 'cvs', isRemoteArea: 'true', isUrgent: '0' });
    expect(r.value).toEqual({ shippingMethod: 'cvs', isRemoteArea: true, isUrgent: false });
  });

  it('不合法的配送方式回傳錯誤', () => {
    const r = normalizeShippingInput({ shippingMethod: 'drone' });
    expect(r.value).toBeNull();
    expect(r.error).toMatch(/配送方式/);
  });

  it('不合法的布林值回傳錯誤', () => {
    expect(normalizeShippingInput({ isRemoteArea: 'yes' }).error).toMatch(/isRemoteArea/);
    expect(normalizeShippingInput({ isUrgent: 2 }).error).toMatch(/isUrgent/);
  });
});
