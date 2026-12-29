import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['tests/integration/**/*.test.js'],
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      // 每個測試檔各自使用一個記憶體 SQLite，不碰 database.sqlite
      DB_PATH: ':memory:',
      JWT_SECRET: process.env.JWT_SECRET || 'test-jwt-secret',
    },
    hookTimeout: 10000,
  },
});
