// @ts-check
/**
 * Playwright reporter：把 E2E 結果寫成 Markdown，供 GitHub Actions run Summary 或本機閱讀。
 *
 * 格式：一行總計，接著每個 spec 一張表——結果、測試名稱與說明（about() 的 description annotation）、
 * 耗時、最終畫面縮圖；snap() 的關鍵步驟截圖以連結列在說明下方。
 *
 * 輸出至 tests/e2e/summary/：
 *   README.md  圖片指向 $E2E_SCREENSHOT_BASE_URL/shots（CI：e2e-screenshots 分支），未設定時用相對路徑 shots/
 *   TEXT.md    同樣的表格但不含截圖欄（無法發佈圖片時使用，例如 fork PR）
 *   shots/     截圖，t<NN>-<n>.png
 */
const { copyFileSync, mkdirSync, rmSync, writeFileSync } = require('fs');
const { join, relative } = require('path');

const OUT = join(__dirname, 'summary');
const THUMB_WIDTH = 320;
const STATUS = {
  passed: '✅',
  failed: '❌',
  timedOut: '⏱️',
  skipped: '⏭️',
  interrupted: '⛔',
};

class SummaryReporter {
  constructor() {
    this.rootDir = '';
    /** @type {Map<string, { test: any, result: any }>} */
    this.rows = new Map();
  }

  onBegin(config) {
    this.rootDir = config.rootDir;
    rmSync(OUT, { recursive: true, force: true });
    mkdirSync(join(OUT, 'shots'), { recursive: true });
  }

  /** 每次嘗試都會呼叫；保留最後一次 */
  onTestEnd(test, result) {
    this.rows.set(test.id, { test, result });
  }

  onEnd(full) {
    const base = (process.env.E2E_SCREENSHOT_BASE_URL || '').replace(/\/$/, '');
    const url = (file) => `${base ? `${base}/shots` : 'shots'}/${file}`;
    const rows = [...this.rows.values()];
    const byFile = new Map();
    for (const row of rows) {
      // 與 Unit / Integration summary 一致，顯示相對專案根目錄的路徑
      const file = relative(process.cwd(), row.test.location.file);
      byFile.set(file, [...(byFile.get(file) || []), row]);
    }

    const count = (...s) => rows.filter((r) => s.includes(r.result.status)).length;
    const failed = count('failed', 'timedOut', 'interrupted');
    const totals = [
      `${count('passed')} passed`,
      failed ? `${failed} failed` : '',
      count('skipped') ? `${count('skipped')} skipped` : '',
      `${rows.length} total`,
      formatDuration(full.duration),
    ].filter(Boolean);
    const head = [`## ${failed || full.status !== 'passed' ? '❌' : '✅'} E2E 測試結果`, '', `**${totals.join(' · ')}**`, ''];
    const withImages = [...head];
    const textOnly = [...head];

    let n = 0;
    for (const [file, fileRows] of byFile) {
      withImages.push(`### ${file}`, '', '| | 測試 | 時間 | 截圖 |', '|:-:|---|--:|:-:|');
      textOnly.push(`### ${file}`, '', '| | 測試 | 時間 |', '|:-:|---|--:|');
      for (const { test, result } of fileRows) {
        n += 1;
        const shots = this.saveShots(`t${String(n).padStart(2, '0')}`, result);
        // 最終畫面當縮圖，其餘命名截圖列為關鍵步驟
        const final = shots.find((s) => s.name === '最終畫面') || shots[shots.length - 1];
        const steps = shots.filter((s) => s !== final);

        const status = STATUS[result.status] || result.status;
        const title = test.titlePath().slice(3).join(' › '); // 去掉 root、project、file
        const description =
          (test.annotations.find((a) => a.type === 'description') || {}).description || '（未提供描述，請用 about() 補上）';
        const error = result.error && result.error.message
          ? `<br>❗ <code>${cell(stripAnsi(result.error.message).split('\n')[0].slice(0, 200))}</code>`
          : '';
        const time = formatDuration(result.duration);
        const text = `<b>${cell(title)}</b><br>${cell(description)}${error}`;

        const stepLinks = steps.length
          ? `<br>關鍵步驟：${steps.map((s) => `<a href="${url(s.file)}">${cell(s.name)}</a>`).join('、')}`
          : '';
        const thumb = final
          ? `<a href="${url(final.file)}"><img src="${url(final.file)}" width="${THUMB_WIDTH}" alt="${cell(final.name)}"></a>`
          : '（只呼叫 API，沒有畫面）';
        withImages.push(`| ${status} | ${text}${stepLinks} | ${time} | ${thumb} |`);

        const stepNames = steps.length ? `<br>關鍵步驟：${steps.map((s) => cell(s.name)).join('、')}` : '';
        textOnly.push(`| ${status} | ${text}${stepNames} | ${time} |`);
      }
      withImages.push('');
      textOnly.push('');
    }

    writeFileSync(join(OUT, 'README.md'), withImages.join('\n'));
    writeFileSync(join(OUT, 'TEXT.md'), textOnly.join('\n'));
  }

  /** 將 PNG 附件複製到 summary/shots；Playwright 自動附加的那張命名為「最終畫面」 */
  saveShots(id, result) {
    const shots = [];
    for (const a of result.attachments) {
      if (a.contentType !== 'image/png') continue;
      const file = `${id}-${shots.length + 1}.png`;
      const target = join(OUT, 'shots', file);
      if (a.body) writeFileSync(target, a.body);
      else if (a.path) copyFileSync(a.path, target);
      else continue;
      shots.push({ name: a.name === 'screenshot' ? '最終畫面' : a.name, file });
    }
    return shots;
  }

  printsToStdio() {
    return false;
  }
}

/** 與 Unit / Integration summary 相同的耗時格式：未滿 1 秒顯示 ms，否則顯示一位小數秒 */
const formatDuration = (ms) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`);

/** 跳脫 HTML-in-Markdown 表格儲存格（`|` 會結束儲存格） */
const cell = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\|/g, '&#124;');
const stripAnsi = (s) => s.replace(/\u001b\[[0-9;]*m/g, ''); // eslint-disable-line no-control-regex

module.exports = SummaryReporter;
