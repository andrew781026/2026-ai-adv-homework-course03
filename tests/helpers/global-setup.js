const fs = require('fs');

// 測試前後清除暫存 SQLite（路徑由 vitest.unit.config.mjs 設定於 TEST_DB_PATH）
function removeTestDb() {
  const dbPath = process.env.TEST_DB_PATH;
  if (!dbPath) return;
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(dbPath + suffix, { force: true });
  }
}

module.exports = function setup() {
  removeTestDb();
  return removeTestDb;
};
