/**
 * Shipping fee module
 *
 * 規則：
 * - 宅配（home）基本運費 120 元
 * - 超商取貨（cvs）基本運費 60 元
 * - 商品小計滿 1,500 元免基本運費（附加費照收）
 * - 偏遠地區加收 200 元
 * - 當日急件加收 250 元
 */

const SHIPPING_METHODS = Object.freeze({
  home: { label: '宅配', baseFee: 120 },
  cvs: { label: '超商取貨', baseFee: 60 },
});

const DEFAULT_SHIPPING_METHOD = 'home';
const FREE_SHIPPING_THRESHOLD = 1500;
const REMOTE_AREA_SURCHARGE = 200;
const URGENT_SURCHARGE = 250;

function isValidShippingMethod(method) {
  return Object.prototype.hasOwnProperty.call(SHIPPING_METHODS, method);
}

/**
 * 將 true/false、"true"/"false"、1/0、"1"/"0" 正規化為 boolean；
 * undefined/null 視為 false；其他值回傳 null 表示不合法。
 */
function toBoolean(value) {
  if (value === undefined || value === null || value === '') return false;
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

/**
 * 驗證並正規化配送輸入。
 * @returns {{ error: string|null, value: { shippingMethod, isRemoteArea, isUrgent }|null }}
 */
function normalizeShippingInput(input = {}) {
  const shippingMethod = input.shippingMethod === undefined || input.shippingMethod === null || input.shippingMethod === ''
    ? DEFAULT_SHIPPING_METHOD
    : input.shippingMethod;

  if (!isValidShippingMethod(shippingMethod)) {
    return { error: `配送方式必須為 ${Object.keys(SHIPPING_METHODS).join(' 或 ')}`, value: null };
  }

  const isRemoteArea = toBoolean(input.isRemoteArea);
  if (isRemoteArea === null) {
    return { error: 'isRemoteArea 必須為布林值', value: null };
  }

  const isUrgent = toBoolean(input.isUrgent);
  if (isUrgent === null) {
    return { error: 'isUrgent 必須為布林值', value: null };
  }

  return { error: null, value: { shippingMethod, isRemoteArea, isUrgent } };
}

/**
 * 計算運費。
 * @param {object} params
 * @param {number} params.subtotal 商品小計（非負整數）
 * @param {'home'|'cvs'} [params.shippingMethod='home']
 * @param {boolean} [params.isRemoteArea=false]
 * @param {boolean} [params.isUrgent=false]
 */
function calculateShipping({ subtotal, shippingMethod = DEFAULT_SHIPPING_METHOD, isRemoteArea = false, isUrgent = false } = {}) {
  if (!Number.isInteger(subtotal) || subtotal < 0) {
    throw new TypeError('subtotal 必須為非負整數');
  }
  if (!isValidShippingMethod(shippingMethod)) {
    throw new TypeError(`不支援的配送方式：${shippingMethod}`);
  }

  const freeShipping = subtotal >= FREE_SHIPPING_THRESHOLD;
  const baseFee = freeShipping ? 0 : SHIPPING_METHODS[shippingMethod].baseFee;
  const remoteSurcharge = isRemoteArea ? REMOTE_AREA_SURCHARGE : 0;
  const urgentSurcharge = isUrgent ? URGENT_SURCHARGE : 0;
  const shippingFee = baseFee + remoteSurcharge + urgentSurcharge;

  return {
    shippingMethod,
    subtotal,
    freeShipping,
    baseFee,
    remoteSurcharge,
    urgentSurcharge,
    shippingFee,
    total: subtotal + shippingFee,
  };
}

module.exports = {
  SHIPPING_METHODS,
  DEFAULT_SHIPPING_METHOD,
  FREE_SHIPPING_THRESHOLD,
  REMOTE_AREA_SURCHARGE,
  URGENT_SURCHARGE,
  isValidShippingMethod,
  normalizeShippingInput,
  calculateShipping,
};
