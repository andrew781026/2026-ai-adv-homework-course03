/**
 * 將 openapi.json 轉換為 Postman Collection v2.1
 *
 * - 所有請求使用 {{baseUrl}}（預設 http://localhost:3001）
 * - Collection 變數：baseUrl、token、sessionId
 * - 登入 / 註冊成功後自動將 JWT 存入 {{token}}
 * - 需要登入的 API（security: bearerAuth）自動帶 Bearer {{token}}；公開 API 設為 noauth
 * - 支援訪客模式的購物車 API 另帶 X-Session-Id: {{sessionId}}
 *
 * 用法：npm run postman（會先執行 npm run openapi）
 */
const fs = require('fs');
const path = require('path');
const Converter = require('openapi-to-postmanv2');

const ROOT = path.join(__dirname, '..');
const OPENAPI_PATH = path.join(ROOT, 'openapi.json');
const OUTPUT_DIR = path.join(ROOT, 'postman');
const OUTPUT_PATH = path.join(OUTPUT_DIR, 'flower-shop.postman_collection.json');
const DEFAULT_BASE_URL = 'http://localhost:3001';

const TOKEN_SCRIPT = [
  'if (pm.response.code === 200 || pm.response.code === 201) {',
  '  const body = pm.response.json();',
  '  if (body && body.data && body.data.token) {',
  "    pm.collectionVariables.set('token', body.data.token);",
  "    console.log('JWT saved to collection variable: token');",
  '  }',
  '}',
];

function convert(spec) {
  return new Promise((resolve, reject) => {
    Converter.convert(
      { type: 'json', data: spec },
      { folderStrategy: 'Tags', requestParametersResolution: 'Example', includeAuthInfoInExample: false },
      (err, result) => {
        if (err) return reject(err);
        if (!result.result) return reject(new Error(result.reason));
        resolve(result.output[0].data);
      }
    );
  });
}

/** 依 openapi 建立 "METHOD /path" → operation 的對照表 */
function buildOperationIndex(spec) {
  const index = new Map();
  for (const [p, methods] of Object.entries(spec.paths || {})) {
    for (const [method, op] of Object.entries(methods)) {
      index.set(`${method.toUpperCase()} ${p}`, op);
    }
  }
  return index;
}

/** Postman URL path（['api','orders',':id']）→ openapi 路徑（/api/orders/{id}） */
function toOpenApiPath(urlPath) {
  return '/' + urlPath.map((seg) => (seg.startsWith(':') ? `{${seg.slice(1)}}` : seg)).join('/');
}

function securityNames(op, spec) {
  const security = op.security !== undefined ? op.security : spec.security || [];
  return security.flatMap((s) => Object.keys(s));
}

function processRequest(item, spec, opIndex) {
  const req = item.request;
  const urlPath = Array.isArray(req.url.path) ? req.url.path : String(req.url.path || '').split('/').filter(Boolean);

  req.url.host = ['{{baseUrl}}'];
  delete req.url.protocol;
  delete req.url.port;
  req.url.path = urlPath;
  const query = (req.url.query || []).map((q) => `${q.key}=${q.value ?? ''}`).join('&');
  req.url.raw = `{{baseUrl}}/${urlPath.join('/')}${query ? `?${query}` : ''}`;

  const op = opIndex.get(`${req.method} ${toOpenApiPath(urlPath)}`);
  if (!op) throw new Error(`找不到對應的 OpenAPI operation：${req.method} ${req.url.raw}`);

  const names = securityNames(op, spec);
  req.header = (req.header || []).filter((h) => !['authorization', 'x-session-id'].includes(String(h.key).toLowerCase()));

  if (names.includes('bearerAuth')) {
    // 繼承 collection 層級的 Bearer {{token}}
    delete req.auth;
  } else {
    req.auth = { type: 'noauth' };
  }

  if (names.includes('sessionId')) {
    req.header.push({
      key: 'X-Session-Id',
      value: '{{sessionId}}',
      description: '訪客購物車識別碼；已登入時以 JWT 優先',
    });
  }

  const isTokenEndpoint = req.method === 'POST' && ['/api/auth/login', '/api/auth/register'].includes(toOpenApiPath(urlPath));
  if (isTokenEndpoint) {
    item.event = (item.event || []).filter((e) => e.listen !== 'test');
    item.event.push({ listen: 'test', script: { type: 'text/javascript', exec: TOKEN_SCRIPT } });
  }

  if (Array.isArray(item.event) && item.event.length === 0) delete item.event;

  // 範例回應中的 URL 亦統一為 {{baseUrl}}
  for (const resp of item.response || []) {
    if (resp.originalRequest && resp.originalRequest.url) {
      resp.originalRequest.url.host = ['{{baseUrl}}'];
      delete resp.originalRequest.url.protocol;
      delete resp.originalRequest.url.port;
    }
  }
}

function walk(items, fn) {
  for (const item of items) {
    if (Array.isArray(item.item)) walk(item.item, fn);
    else if (item.request) fn(item);
  }
}

async function main() {
  if (!fs.existsSync(OPENAPI_PATH)) {
    throw new Error('找不到 openapi.json，請先執行 npm run openapi');
  }
  const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));
  const collection = await convert(spec);
  const opIndex = buildOperationIndex(spec);

  collection.info.name = spec.info.title || 'Flower Shop API';
  collection.info.description = `${spec.info.description || ''}\n\n先執行「Auth / 登入」取得 JWT，之後需要登入的 API 會自動帶入 Bearer Token。`;

  collection.variable = [
    { key: 'baseUrl', value: DEFAULT_BASE_URL, type: 'string' },
    { key: 'token', value: '', type: 'string' },
    { key: 'sessionId', value: '', type: 'string' },
  ];

  collection.auth = {
    type: 'bearer',
    bearer: [{ key: 'token', value: '{{token}}', type: 'string' }],
  };

  // 訪客模式：若 sessionId 為空自動產生一組
  collection.event = [
    {
      listen: 'prerequest',
      script: {
        type: 'text/javascript',
        exec: [
          "if (!pm.collectionVariables.get('sessionId')) {",
          "  pm.collectionVariables.set('sessionId', 'postman-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10));",
          '}',
        ],
      },
    },
  ];

  walk(collection.item, (item) => processRequest(item, spec, opIndex));

  const json = JSON.stringify(collection, null, 2);
  JSON.parse(json); // 驗證為有效 JSON

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, json + '\n');

  let count = 0;
  walk(collection.item, () => count++);
  console.log(`Postman collection generated: ${path.relative(ROOT, OUTPUT_PATH)} (${count} requests)`);
}

main().catch((err) => {
  console.error('[postman] 產生失敗：', err.message);
  process.exit(1);
});
