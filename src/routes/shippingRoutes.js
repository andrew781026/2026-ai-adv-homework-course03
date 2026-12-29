const express = require('express');
const { normalizeShippingInput, calculateShipping, SHIPPING_METHODS } = require('../utils/shipping');

const router = express.Router();

/**
 * @openapi
 * /api/shipping/quote:
 *   get:
 *     summary: 試算運費
 *     description: 依商品小計、配送方式、偏遠地區與當日急件試算運費，規則與建立訂單時相同。
 *     tags: [Shipping]
 *     parameters:
 *       - in: query
 *         name: subtotal
 *         required: true
 *         schema:
 *           type: integer
 *           minimum: 0
 *       - in: query
 *         name: shippingMethod
 *         schema:
 *           type: string
 *           enum: [home, cvs]
 *           default: home
 *       - in: query
 *         name: isRemoteArea
 *         schema:
 *           type: boolean
 *           default: false
 *       - in: query
 *         name: isUrgent
 *         schema:
 *           type: boolean
 *           default: false
 *     responses:
 *       200:
 *         description: 成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   $ref: '#/components/schemas/ShippingQuote'
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       400:
 *         description: 參數不合法
 */
router.get('/quote', (req, res) => {
  const subtotal = Number(req.query.subtotal);
  if (req.query.subtotal === undefined || !Number.isInteger(subtotal) || subtotal < 0) {
    return res.status(400).json({
      data: null,
      error: 'VALIDATION_ERROR',
      message: 'subtotal 必須為非負整數'
    });
  }

  const input = normalizeShippingInput(req.query);
  if (input.error) {
    return res.status(400).json({ data: null, error: 'VALIDATION_ERROR', message: input.error });
  }

  res.json({
    data: calculateShipping({ subtotal, ...input.value }),
    error: null,
    message: '成功'
  });
});

/**
 * @openapi
 * /api/shipping/methods:
 *   get:
 *     summary: 取得配送方式與基本運費
 *     tags: [Shipping]
 *     responses:
 *       200:
 *         description: 成功
 */
router.get('/methods', (req, res) => {
  const methods = Object.entries(SHIPPING_METHODS).map(([value, m]) => ({ value, label: m.label, baseFee: m.baseFee }));
  res.json({ data: { methods }, error: null, message: '成功' });
});

module.exports = router;
