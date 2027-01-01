// Optional end-to-end tests. Network access to model providers is intercepted before any interaction.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.MAP_URL || 'http://127.0.0.1:47832/';
const externalFiles = process.env.MAP_TEST_FILES;
const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || 'chrome' });
const demoDir = fileURLToPath(new URL('../examples/', import.meta.url));
const content = '读者支持延长开放，因为下班后才有时间来借书。\n馆员反对延长开放，因为多开两小时需要再招人。';
const mock = {
  title: '图书馆的闭馆时间',
  mode: 'debate',
  question: '图书馆该不该延长开放？',
  sides: [
    {
      label: '支持延长开放',
      who: '读者',
      claim: '读者支持延长开放',
      basis: { ref: 1, quote: '读者支持延长开放' },
      points: [{ text: '方便下班后来借书', ref: 1, quote: '下班后才有时间来借书', kind: '理由' }],
    },
    {
      label: '反对延长开放',
      who: '馆员',
      claim: '馆员反对延长开放',
      basis: { ref: 2, quote: '馆员反对延长开放' },
      points: [{ text: '需要额外人手', ref: 2, quote: '多开两小时需要再招人', kind: '理由' }],
    },
  ],
};
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 1366, height: 768 },
  acceptDownloads: true,
  serviceWorkers: 'block',
});
page.setDefaultTimeout(12500);
const el = (s) => page.locator(s);
const click = (s) => el(s).first().click();
const txt = (s) => el(s).first().textContent();
const errorEvents = [],
  requests = [],
  violations = [];
page.on('pageerror', (e) => errorEvents.push(e.message));
page.on('dialog', (d) => d.accept());
const secret = 'not-a-real-credential-' + Math.random().toString(36).slice(2);
const personal = '我亲自写下的测试理由。',
  change = '我需要先看真实的客流记录。';
let simulate = 'ok';
const prompts = [];
const fakeX = {
  status: {
    id: '1234567',
    text: content.split('\n')[0],
    author: { name: '测试', id: '8', screen_name: 'sample' },
    replies: 2,
  },
  replies: [
    {
      id: '2345678',
      text: content.split('\n')[1],
      author: { screen_name: 'private_handle', id: '9' },
      replying_to: { status: '1234567' },
    },
    {
      id: '2345679',
      text: '排除这一条讨论',
      author: { screen_name: 'second', id: '10' },
      replying_to: { status: '1234567' },
    },
    {
      id: '2345680',
      text: '第三条回复内容',
      author: { screen_name: 'sample', id: '8' },
      replying_to: { status: '2345678' },
    },
    {
      id: '2345680',
      text: '重复记录',
      author: { screen_name: 'sample', id: '8' },
      replying_to: { status: '2345678' },
    },
    {
      id: '2345681',
      text: '不在本帖',
      author: { screen_name: 'sample', id: '8' },
      replying_to: { status: '42' },
    },
  ],
  cursor: { bottom: '2' },
};

const paths = { chat: '/v1/chat/completions', messages: '/v1/messages', responses: '/v1/responses' };
const payload = (kind, text) =>
  kind === 'messages'
    ? { content: [{ type: 'text', text }] }
    : kind === 'chat'
      ? { choices: [{ message: { content: text } }] }
      : {
          output: [
            { type: 'reasoning', summary: [] },
            { type: 'message', content: [{ type: 'output_text', text }] },
          ],
        };
await page.route('**/*', async (route) => {
  const req = route.request(),
    u = new URL(req.url());
  if (u.origin === new URL(base).origin) {
    if (req.headers().authorization || req.headers()['x-api-key'] || req.postData()?.includes(secret))
      violations.push('unexpected key on origin');
    return route.continue();
  }
  if (u.hostname === 'api.fxtwitter.com' && u.pathname === '/2/conversation/1234567') {
    if (req.headers().authorization || req.headers()['x-api-key'] || req.url().includes(secret))
      violations.push('model key sent to reader');
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      json: u.search
        ? {
            ...fakeX,
            cursor: {},
            replies: [
              {
                id: '555',
                text: '后续页的评论',
                author: { screen_name: 'one' },
                replying_to: { status: '1234567' },
              },
            ],
          }
        : fakeX,
    });
  }
  if (['api.openai.com', 'api.anthropic.com', 'gateway.example.com'].includes(u.hostname)) {
    const kind = Object.keys(paths).find((k) => u.pathname.endsWith(paths[k]));
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (!kind) {
      violations.push('wrong endpoint');
      return route.abort();
    }
    const body = req.postDataJSON(),
      h = req.headers();
    const authOK =
      kind === 'messages'
        ? h['x-api-key'] === secret &&
          h['anthropic-version'] === '2023-06-01' &&
          (u.hostname !== 'api.anthropic.com' || h['anthropic-dangerous-direct-browser-access'] === 'true')
        : h.authorization === 'Bearer ' + secret;
    if (!authOK || req.method() !== 'POST') violations.push('missing or incorrect auth ' + kind);
    if (req.postData().includes(personal) || req.postData().includes(change) || req.postData().includes(secret))
      violations.push('unexpected private text in body');
    const prompt =
      kind === 'chat' ? body.messages[0].content : kind === 'messages' ? body.system : body.instructions;
    const user = kind === 'responses' ? body.input : body.messages.at(-1).content;
    const stage = user === 'OK' ? 'test' : prompt?.includes('整数评分') ? 'verify' : 'analyze';
    requests.push([kind, stage]);
    if (stage === 'analyze') prompts.push(user);
    if (simulate === 'badkey')
      return route.fulfill({ status: 401, headers, json: { error: { message: secret } } });
    if (simulate === 'malformed')
      return route.fulfill({ status: 200, headers, json: payload(kind, '{"sides":[]}') });
    if (simulate === 'long') {
      await new Promise((r) => setTimeout(r, 1600));
    }
    const answer = stage === 'test' ? 'OK' : stage === 'verify' ? '[2,2,2,2]' : JSON.stringify(mock);
    return route.fulfill({ status: 200, headers, json: payload(kind, answer) }).catch(() => {});
  }
  violations.push('unexpected host ' + u.hostname);
  await route.abort();
});
const saved = async () => {
  return page.evaluate(async () => {
    const d = await new Promise((resolve, reject) => {
      const r = indexedDB.open('opinion-map-v1');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return new Promise((resolve) => {
      const q = d.transaction('articles').objectStore('articles').getAll();
      q.onsuccess = () => {
        resolve({ articles: q.result, ls: { ...localStorage }, ss: { ...sessionStorage } });
        d.close();
      };
    });
  });
};
const waitForResult = async () => {
  await page.waitForFunction(
    () => !document.querySelector('#importDlg').open || !document.querySelector('#importError').hidden
  );
  if (await el('#importDlg').isVisible()) throw Error(await txt('#importError'));
};
const openImport = () => click('[data-action="import"]');
const openSettings = () => click('[data-action="settings"]');
async function preview(title = '图书馆的闭馆时间', text = content) {
  await openImport();
  await click('.tabs [data-tab=text]');
  await el('#articleName').fill(title);
  await el('#articleText').fill(text);
  await click('#submitDoc');
  await el('#previewInput').waitFor();
}
async function checkCitations(count) {
  const reasons = el('#diagram [data-hit^="point:"]');
  assert.equal(await reasons.count(), count);
  for (let i = 0; i < count; i++) {
    await reasons.nth(i).click();
    const quote = await txt('#thought .quoteText');
    await click('#thought .cite');
    assert.equal(await txt('#readBody mark'), quote);
    await page.keyboard.press('Escape');
  }
  await click('#thought .detailTop button');
}
async function enterSettings(v, k) {
  await openSettings();
  await el('#engine').selectOption('api');
  await el('#vendor').selectOption(v);
  if (v === 'gateway') {
    await el('#base').fill('https://gateway.example.com/v1/chat/completions');
    await el('#model').fill('custom-model');
  }
  await el('#protocol').selectOption(k);
  assert.ok((await txt('#endpoint')).endsWith(paths[k]));
  await el('#secret').fill(secret);
}
try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await el('#diagram svg').waitFor();
  assert.equal(await el('#diagram .mapNode').count(), 10);
  await checkCitations(6);
  await click('#larger');
  assert.equal(await txt('#zoomValue'), '118%');
  await click('#zoomValue');
  assert.equal(await txt('#zoomValue'), '100%');
  await click('#focus');
  assert.equal(await el('#thought').isVisible(), false);
  await page.keyboard.press('Escape');
  await click('[data-action=source]');
  await el('#sourceSearch').fill('学生');
  await el('#readBody mark.target').waitFor();
  assert.ok((await el('#readBody mark').count()) > 1);
  await el('#sourceSearch').press('Enter');
  assert.match(await txt('#matchCount'), /^2/);
  await click('#sourceDlg [data-close]');
  console.log('OK demo, 6 precise citations, text search, zoom, map focus');
  await openImport();
  await el('#settingsDlg').waitFor();
  assert.equal(await el('#importDlg').isVisible(), false);
  assert.equal(await el('#engine option[value=quick]').count(), 0);
  await click('#applySettings');
  await el('#settingsNotice').filter({ hasText: 'API Key' }).waitFor();
  assert.equal(requests.length, 0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'https://x.com/sample/status/1234567');
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    );
  });
  await el('#settingsDlg').waitFor();
  await el('#secret').fill(secret);
  simulate = 'badkey';
  await click('#applySettings');
  await el('#settingsNotice').filter({ hasText: '401' }).waitFor();
  assert.equal(await el('#importDlg').isVisible(), false);
  assert.equal(prompts.length, 0);
  simulate = 'ok';
  await click('#applySettings');
  await el('#importDlg').waitFor();
  assert.equal(await el('#url').inputValue(), 'https://x.com/sample/status/1234567');
  await click('#submitDoc');
  await el('#previewInput').waitFor();
  await click('#previewDiscussion');
  assert.equal(await el('.reviewRow').count(), 3);
  assert.match(await txt('#commentSummary'), /2 条，楼中楼 1 条/);
  await click('#moreComments');
  await el('.reviewRow').nth(3).waitFor();
  assert.equal(await el('.reviewRow').count(), 4);
  await el('#selectComments').uncheck();
  await el('.reviewRow input').first().check();
  await click('#submitDoc');
  await waitForResult();
  assert.match(prompts.at(-1), /【正文】/);
  assert.match(prompts.at(-1), /【评论1·发言人1】/);
  assert.ok(!prompts.at(-1).includes('private_handle') && !prompts.at(-1).includes('排除这一条讨论'));
  await click('#discussionLink');
  assert.equal(await el('.srcComment').count(), 1);
  assert.equal(await el('.srcComment a').getAttribute('href'), 'https://x.com/private_handle/status/2345678');
  await click('#sourceBodyTab');
  assert.equal(await el('.srcComment').count(), 0);
  await page.keyboard.press('Escape');
  await click('#diagram [data-hit="point:1:0"]');
  await click('#thought .cite');
  assert.equal(await txt('.srcComment mark'), content.split('\n')[1]);
  await page.keyboard.press('Escape');
  await click('.detailTop button');
  console.log(
    'OK AI required before import, failed test stops paste, X reply tree and paging, selection privacy and quote jump'
  );
  for (const [vendor, kind] of [
    ['openai', 'chat'],
    ['openai', 'responses'],
    ['anthropic', 'messages'],
    ['gateway', 'responses'],
  ]) {
    await enterSettings(vendor, kind);
    await click('#testModel');
    await el('#settingsNotice.good').filter({ hasText: '连接成功' }).waitFor();
    await el('#storeNotes').check();
    await click('#applySettings');
    assert.equal(await el('#secret').inputValue(), '');
    await preview();
    assert.deepEqual(requests.at(-1), [kind, 'test']);
    await click('#submitDoc');
    await waitForResult();
    assert.deepEqual(requests.slice(-3), [
      [kind, 'test'],
      [kind, 'analyze'],
      [kind, 'verify'],
    ]);
    assert.match(await txt('#analysisBadge'), /模型分析.*观点对照/);
    await checkCitations(2);
    console.log('OK mocked protocol', vendor, kind, 'connection, analysis, verification, evidence');
  }
  await click('.forward');
  assert.match(await txt('.inlineAlert'), /先选/);
  await click('#thought .choice');
  await click('.forward');
  assert.equal(await el('.noteText').inputValue(), '');
  await el('.noteText').fill(personal);
  await click('.forward');
  assert.match(await txt('.challenge'), /馆员/);
  await el('.noteText').fill(change);
  await click('.forward');
  assert.match(await txt('.step3'), /亲自写下/);
  await click('.forward');
  const [md] = await Promise.all([page.waitForEvent('download'), click('[data-out=md]')]);
  const mdText = await readFile(await md.path(), 'utf8');
  assert.ok(
    mdText.includes(personal) &&
      mdText.includes(change) &&
      mdText.includes('第 2 段') &&
      !mdText.includes(secret)
  );
  const [png] = await Promise.all([page.waitForEvent('download'), click('[data-out=png]')]);
  const image = await readFile(await png.path());
  assert.ok(image.length > 16000 && image.readUInt32BE(16) > 1900);
  await page.keyboard.press('Escape');
  const db = await saved();
  assert.ok(db.articles.length >= 4);
  assert.ok(!JSON.stringify(db).includes(secret));
  assert.ok(JSON.stringify(db.articles).includes(personal));
  const n = requests.length;
  await click('#redo');
  await click('#submitDoc');
  await waitForResult();
  assert.equal(requests.length, n + 2);
  assert.deepEqual(violations, []);
  await openSettings();
  await el('#base').fill('https://other.example.com/v1');
  assert.equal(await el('#secret').inputValue(), '');
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await el('#diagram svg').waitFor();
  await openSettings();
  assert.equal(await el('#engine').inputValue(), 'api');
  await el('#engine').selectOption('api');
  assert.equal(await el('#secret').inputValue(), '');
  await page.keyboard.press('Escape');
  await click('[data-action=history]');
  await el('#recordRows .recordBtn').filter({ hasText: '思考完成' }).first().click();
  assert.match(await txt('.step3'), /真实的客流/);
  await click('[data-action=history]');
  await click('#removeAll');
  assert.equal((await saved()).articles.length, 0);
  await page.keyboard.press('Escape');
  console.log('OK notes, opposing quote, downloads, session key removal, rerun, opt-in history and deletion');
  await enterSettings('openai', 'responses');
  simulate = 'badkey';
  await click('#testModel');
  await el('#settingsNotice').filter({ hasText: '401' }).waitFor();
  assert.ok(!(await txt('#settingsNotice')).includes(secret));
  await el('#storeNotes').uncheck();
  simulate = 'ok';
  await click('#applySettings');
  await el('#settingsDlg').waitFor({ state: 'hidden' });
  simulate = 'malformed';
  await preview();
  await click('#submitDoc');
  await el('#importError').waitFor();
  assert.match(await txt('#importError'), /原文定位/);
  simulate = 'long';
  await click('#submitDoc');
  await click('#stop');
  await el('#previewInput').waitFor();
  await page.keyboard.press('Escape');
  simulate = 'ok';
  await openImport();
  await el('#url').fill('http://127.0.0.1/private');
  await click('#submitDoc');
  await el('#importError').waitFor();
  assert.match(await txt('#importError'), /公开域名/);
  await el('#url').fill('https://mp.weixin.qq.com/s/abcdefghijk');
  await el('#useReader').uncheck();
  await click('#submitDoc');
  await el('#importError').filter({ hasText: '跨域' }).waitFor();
  await click('#quickFix [data-tab=text]');
  await el('#articleText').waitFor();
  await page.keyboard.press('Escape');
  console.log('OK key rejection, unsafe URL, no proxy, ungrounded reply, abort and retry');
  for (const [filename, test, mode] of [
    ['四天工作制.md', '设计组', '观点对照'],
    ['只陈述一方.txt', '自习室', '单方主张'],
    ['社区通知.txt', '阅览室', '信息要点'],
    ...(externalFiles
      ? [
          ['验收文章.docx', '馆员', '观点对照'],
          ['验收文章.pdf', '馆员', '观点对照'],
        ]
      : []),
    ['untrusted.html', '真正的文章', '单方主张'],
  ]) {
    await openImport();
    await click('.tabs [data-tab=file]');
    const f = filename.endsWith('.html')
      ? {
          name: filename,
          mimeType: 'text/html',
          buffer: Buffer.from(
            '<title>安全测试</title><article><h1>真正的文章</h1><p>读者支持延长开放，因为下班后才有时间来借书。</p><img src="https://tracker.example.org/ad" onerror="window.attacked=1"><script>window.attacked=1</script></article>'
          ),
        }
      : (filename.includes('验收') ? externalFiles + '/' : demoDir) + filename;
    await el('#upload').setInputFiles(f);
    await el('#previewInput:visible,#importError:visible').first().waitFor({ timeout: 30000 });
    if (await el('#importError').isVisible()) throw Error(filename + ' ' + (await txt('#importError')));
    assert.ok(((await txt('#readPreview')) + (await txt('#readHeading'))).includes(test), filename + ' text');
    if (!filename.includes('验收') && !filename.endsWith('.html')) {
      await page.keyboard.press('Escape');
    } else {
      await click('#submitDoc');
      await waitForResult();
      assert.ok((await txt('#analysisBadge')).includes(mode), filename + ' mode');
    }
    console.log('OK import', filename);
  }
  await openImport();
  await click('.tabs [data-tab=file]');
  await el('#upload').setInputFiles({
    name: 'wechat.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<h1 id="activity-name">图书馆</h1><div id="js_content">' +
        content.split('\n')[0] +
        '</div><section id="js_comment_list"><li class="wx_comment_item"><span class="nickname">小李</span><div class="comment_content">' +
        content.split('\n')[1] +
        '</div></li></section>'
    ),
  });
  await el('#previewInput').waitFor();
  assert.ok(!(await txt('#readPreview')).includes('馆员'));
  await click('#previewDiscussion');
  assert.equal(await el('.reviewRow').count(), 1);
  await click('#manageComments');
  await el('#manualComments').fill('小周：建议试点。\n小周：建议试点。');
  await click('#addComments');
  assert.equal(await el('.reviewRow').count(), 2);
  await click('#manageComments');
  await el('#commentFile').setInputFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{ author: 'Alice', text: '这是一条补充意见。' }])),
  });
  await el('.reviewRow').nth(2).waitFor();
  assert.equal(await el('.reviewRow').count(), 3);
  await click('#submitDoc');
  await waitForResult();
  await click('#discussionLink');
  assert.match(await txt('#readBody'), /小李/);
  await page.keyboard.press('Escape');
  assert.ok(!(await page.evaluate(() => window.attacked)));
  console.log('OK WeChat archive and manual comment entry, duplicate removal, extra JSON comments');
  await preview(
    '正文之外还有哪些想法？',
    content + '\n## 评论区\n小周：这周先去参观一下。\n小张：想看看下周的日程。'
  );
  await click('#submitDoc');
  await waitForResult();
  assert.ok(await el('#replyStrip').isVisible());
  const requestCount = requests.length;
  await click('#nextExcerpt');
  assert.match(await txt('#excerptText'), /下周的日程/);
  await click('#openExcerpt');
  assert.equal(await txt('#readBody mark'), '想看看下周的日程。');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await click('#prevExcerpt');
  await click('#openExcerpt');
  assert.equal(await txt('#readBody mark'), '这周先去参观一下。');
  assert.equal(requests.length, requestCount);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1366, height: 768 });
  console.log(
    'OK uncited comments visible, navigation and original quotes on desktop and phone without more model calls'
  );
  if (externalFiles) {
    await openImport();
    await click('.tabs [data-tab=file]');
    await el('#upload').setInputFiles(externalFiles + '/空白.pdf');
    await el('#importError').waitFor();
    assert.match(await txt('#importError'), /文字层/);
    await page.keyboard.press('Escape');
  }
  await preview(
    '<b>样例标题</b>',
    '读者支持延长开放，因为下班后才有时间来借书。\n馆员反对延长开放，因为多开两小时需要再招人。'
  );
  await click('#submitDoc');
  await waitForResult();
  assert.equal(await el('#articleTitle b').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await el('#smallTree').isVisible());
  await click('.mpoint');
  await el('.detailPane').waitFor();
  await click('.detailPane .cite');
  await el('#readBody mark').waitFor();
  await page.keyboard.press('Escape');
  await click('.detailTop button');
  await click('#phoneThink');
  await click('.choice');
  await click('.forward');
  await el('.noteText').fill('我在手机上自己写。');
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await openImport();
  await click('.tabs [data-tab=text]');
  await el('#articleText').fill('太短');
  await click('#submitDoc');
  await el('#importError').waitFor();
  await page.keyboard.press('Escape');
  assert.equal((await saved()).articles.length, 0);
  await openSettings();
  await click('#clearKey');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+o');
  await el('#settingsDlg').waitFor();
  assert.equal(await el('#importDlg').isVisible(), false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['扩展阅读内容，尚未连接。'], 'test.md', { type: 'text/plain' }));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  });
  await el('#settingsDlg').waitFor();
  assert.equal(await el('#importDlg').isVisible(), false);
  assert.deepEqual(violations, []);
  assert.deepEqual(errorEvents, []);
  console.log(
    'OK mobile map + evidence + own words, private history, no page errors or unexpected network calls'
  );
} finally {
  await browser.close();
}
