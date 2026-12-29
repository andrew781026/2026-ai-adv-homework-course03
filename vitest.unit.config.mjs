import { defineConfig } from 'vitest/config';
import os from 'node:os';
import path from 'node:path';

// 每次執行使用獨立的暫存 SQLite，避免動到專案的 database.sqlite
const TEST_DB_PATH = path.join(os.tmpdir(), `flower-shop-test-${process.pid}.sqlite`);
process.env.TEST_DB_PATH = TEST_DB_PATH;

export default defineConfig({
  test: {
    globals: true,
    include: ['tests/unit/**/*.test.js'],
    fileParallelism: false,
    globalSetup: ['./tests/helpers/global-setup.js'],
    env: {
      NODE_ENV: 'test',
      DB_PATH: TEST_DB_PATH,
      JWT_SECRET: process.env.JWT_SECRET || 'test-jwt-secret',
    },
    hookTimeout: 10000,
  },
});
