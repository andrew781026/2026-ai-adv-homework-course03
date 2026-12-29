const swaggerOptions = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'E-Commerce Demo API',
      version: '1.0.0',
      description: '花卉電商網站 REST API'
    },
    servers: [{ url: 'http://localhost:3001' }],
    components: {
      schemas: {
        ShippingQuote: {
          type: 'object',
          properties: {
            shippingMethod: { type: 'string', enum: ['home', 'cvs'] },
            subtotal: { type: 'integer', description: '商品小計' },
            freeShipping: { type: 'boolean', description: '是否達免基本運費門檻（1,500 元）' },
            baseFee: { type: 'integer', description: '基本運費（宅配 120 / 超商 60，滿額為 0）' },
            remoteSurcharge: { type: 'integer', description: '偏遠地區附加費（200）' },
            urgentSurcharge: { type: 'integer', description: '當日急件附加費（250）' },
            shippingFee: { type: 'integer', description: '運費合計' },
            total: { type: 'integer', description: '小計 + 運費' }
          }
        }
      },
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        },
        sessionId: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Session-Id'
        }
      }
    }
  },
  apis: ['./src/routes/*.js']
};

module.exports = swaggerOptions;
