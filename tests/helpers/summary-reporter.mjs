import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Vitest reporter：將測試結果寫成 Markdown，供 GitHub Actions run Summary 顯示。
 *
 * 格式：標題 + 一行總計，接著每個測試檔一張表（狀態、測試名稱、耗時；失敗時附錯誤第一行）。
 * 輸出至 summary/<SUMMARY_NAME>.md（預設 vitest.md），workflow 再 cat 進 $GITHUB_STEP_SUMMARY。
 *
 * 環境變數：
 *   SUMMARY_NAME   輸出檔名（不含副檔名），例如 unit、integration
 *   SUMMARY_TITLE  標題，例如「Unit 測試結果」
 */
const OUT = 'summary';
const STATUS = {
  pass: '✅',
  fail: '❌',
  skip: '⏭️',
  todo: '📝',
  run: '⛔',
};

export default class SummaryReporter {
  onInit(ctx) {
    this.ctx = ctx;
    this.startedAt = Date.now();
  }

  onFinished(files = [], errors = []) {
    const root = this.ctx?.config?.root ?? process.cwd();
    const name = process.env.SUMMARY_NAME || 'vitest';
    const title = process.env.SUMMARY_TITLE || 'Vitest 測試結果';

    const rows = [];
    const byFile = new Map();
    for (const file of files) {
      const fileRows = [];
      collect(file.tasks ?? [], [], fileRows);
      // 檔案層級錯誤（例如 import 失敗）時沒有任何 test
      if (fileRows.length === 0 && file.result?.state === 'fail') {
        fileRows.push({ state: 'fail', title: '（測試檔載入失敗）', duration: 0, error: firstError(file.result) });
      }
      byFile.set(relative(root, file.filepath), fileRows);
      rows.push(...fileRows);
    }

    const count = (...states) => rows.filter((r) => states.includes(r.state)).length;
    const failed = count('fail', 'run');
    const duration = ((Date.now() - this.startedAt) / 1000).toFixed(1);
    const totals = [
      `${count('pass')} passed`,
      failed ? `${failed} failed` : '',
      count('skip', 'todo') ? `${count('skip', 'todo')} skipped` : '',
      `${rows.length} total`,
      `${duration}s`,
    ].filter(Boolean);

    const icon = failed || errors.length ? '❌' : '✅';
    const out = [`## ${icon} ${title}`, '', `**${totals.join(' · ')}**`, ''];

    for (const [file, fileRows] of byFile) {
      const fileFailed = fileRows.some((r) => r.state === 'fail' || r.state === 'run');
      const passed = fileRows.filter((r) => r.state === 'pass').length;
      // 全數通過的檔案預設收合，失敗的展開
      out.push(
        `<details${fileFailed ? ' open' : ''}>`,
        `<summary><b>${cell(file)}</b>（${passed}/${fileRows.length}）</summary>`,
        '',
        '| | 測試 | 時間 |',
        '|:-:|---|--:|'
      );
      for (const r of fileRows) {
        const err = r.error ? `<br>❗ <code>${cell(r.error)}</code>` : '';
        out.push(`| ${STATUS[r.state] ?? r.state} | ${cell(r.title)}${err} | ${(r.duration / 1000).toFixed(2)}s |`);
      }
      out.push('', '</details>', '');
    }

    if (errors.length) {
      out.push('### 未處理的錯誤', '');
      for (const e of errors) out.push(`- <code>${cell(oneLine(e?.message ?? String(e)))}</code>`);
      out.push('');
    }

    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `${name}.md`), out.join('\n'));
  }
}

function collect(tasks, path, rows) {
  for (const task of tasks) {
    if (task.type === 'suite') {
      collect(task.tasks ?? [], [...path, task.name], rows);
    } else if (task.type === 'test' || task.type === 'custom') {
      const state = task.result?.state ?? (task.mode === 'skip' || task.mode === 'todo' ? task.mode : 'skip');
      rows.push({
        state,
        title: [...path, task.name].join(' › '),
        duration: task.result?.duration ?? 0,
        error: state === 'fail' ? firstError(task.result) : '',
      });
    }
  }
}

function firstError(result) {
  const e = result?.errors?.[0];
  return e ? oneLine(e.message ?? String(e)) : '';
}

const stripAnsi = (s) => s.replace(/\u001b\[[0-9;]*m/g, ''); // eslint-disable-line no-control-regex
const oneLine = (s) => stripAnsi(String(s)).split('\n')[0].slice(0, 200);

/** 跳脫 HTML-in-Markdown 表格儲存格（`|` 會結束儲存格） */
const cell = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\|/g, '&#124;');
