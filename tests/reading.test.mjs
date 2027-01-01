import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  readText,
  makeDocument,
  publicUrl,
  readXStatus,
  cleanWechatRows,
  sourceType,
  readLink,
} from '../web/read.js';
import { makeUnits, quickMap, validateMap, checkQuotes, parseJSON, analyze } from '../web/analysis.js';
import { markdown } from '../web/export.js';

const raw = (name) =>
  readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8')
    .split('\n')
    .filter((x) => x && !x.startsWith('#'));
const fixture = (name) => makeDocument(raw(name), { title: '议题讨论' });
for (const [name, expected, num] of [
  ['校刊辩论-大学课堂.md', 'debate', 3],
  ['四天工作制.md', 'debate', 3],
  ['只陈述一方.txt', 'single', 1],
  ['社区通知.txt', 'info', 1],
]) {
  test('Quick mode preserves exact quotes for ' + name, () => {
    const doc = fixture(name),
      m = quickMap(doc);
    assert.equal(m.mode, expected);
    assert.equal(m.sides.length, num);
    assert.ok(checkQuotes(doc, m));
    if (name === '四天工作制.md')
      assert.deepEqual(
        m.sides.map((s) => s.speaker),
        ['设计组', '客户支持组', '运营组']
      );
    m.sides[0].points[0].quote += '假';
    assert.equal(checkQuotes(doc, m), false);
  });
}
test('Public URL hygiene and recognized share link forms', () => {
  assert.equal(
    publicUrl('mp.weixin.qq.com/s/abcdefghijklmnop?scene=123&from=sharing#abc').href,
    'https://mp.weixin.qq.com/s/abcdefghijklmnop'
  );
  assert.equal(
    publicUrl('https://mp.weixin.qq.com/s?__biz=xx&mid=12&idx=1&sn=abc&scene=9').search,
    '?__biz=xx&mid=12&idx=1&sn=abc'
  );
  assert.equal(sourceType('https://x.com/i/article/1234567'), 'x');
  assert.equal(sourceType('https://twitter.com/user/status/234?s=12'), 'x');
  assert.equal(publicUrl('https://example.org/intro?v=3&utm_source=s').href, 'https://example.org/intro?v=3');
  for (const bad of [
    'javascript:alert(1)',
    'https://user:pw@example.org/',
    'https://example.org/a?auth=abc',
    'http://localhost',
    'http://192.168.1.9/file',
    'http://host.local/post',
    'https://x.com/user',
    'https://mp.weixin.qq.com/profile',
    'https://example.org:8001/a',
  ])
    assert.throws(() => publicUrl(bad));
});
test('Reads only an X post or its article text and checks the ID', () => {
  const u = publicUrl('https://x.com/test/status/345');
  const data = {
    tweet: {
      id: '345',
      author: { name: 'D' },
      article: {
        title: '一个标题',
        content: {
          blocks: [
            { type: 'atomic', text: 'external' },
            {
              type: 'unstyled',
              text: '请查看阅读活动的真实通知。周六上午在阅览室举行图书交换，报名参加需要自备图书和登记个人编号。',
            },
          ],
        },
      },
    },
  };
  const doc = readXStatus(data, u);
  assert.equal(doc.source, 'X 长文');
  assert.equal(doc.paragraphs.length, 1);
  assert.ok(!doc.paragraphs.join('').includes('external'));
  assert.throws(() => readXStatus({ tweet: { id: '123', text: 'wrong' } }, u));
  assert.throws(() => readXStatus({ tweet: { id: '345', text: 'https://t.co/aBc' } }, u));
});
test('Known WeChat menu sequences are stripped only at the document edge', () => {
  const body = ['正文里讨论的是微信扫一扫如何使用。', '不喜欢', '知道了', '这两句是文中主人公的对白。'];
  const raw = [
    '作者名',
    '在小说阅读器读本章',
    '去阅读',
    '怎样使用',
    '微信扫一扫',
    ...body,
    '不喜欢',
    '知道了',
    '微信扫一扫',
    '使用小程序',
    'extra',
  ];
  assert.deepEqual(cleanWechatRows(raw, '怎样使用微信扫一扫', '作者名'), body);
});
test('Disabling public readers makes no outside call on a WeChat link', async (t) => {
  const f = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('network');
  });
  await assert.rejects(readLink('https://mp.weixin.qq.com/s/abcdefghijkl', { reader: false }), /跨域/);
  assert.equal(f.mock.callCount(), 0);
});
test('Limits, Unicode and normalized paragraph offsets', () => {
  assert.throws(() => makeDocument('太短'));
  assert.throws(() => makeDocument(['文'.repeat(80001)]));
  const d = readText('  图书馆的📚藏书。读者支持延长开放，因为时间不够。   \n' + '📒标注'.repeat(380));
  for (const u of makeUnits(d.paragraphs))
    assert.equal(d.paragraphs[u.p].slice(u.start, u.start + u.s.length), u.s);
});
test('Only quoted statements become stances. An unsupported explanation gets dropped.', async () => {
  const d = readText(
    '应该为大家延长图书馆时间吗？\n读者支持延长开放。下班后才有时间来借书。\n馆员反对延长开放。多开两小时需要再招人。'
  );
  const raw = {
    mode: 'debate',
    question: '图书馆应该延长开放吗？',
    sides: [
      {
        label: '支持延长开放',
        who: '读者',
        basis: { ref: 2, quote: '读者支持延长开放' },
        points: [
          { text: '下班后借书', ref: 3, quote: '才有时间来借书', kind: '理由' },
          { text: '新补贴', ref: 1, quote: '有特别补贴' },
        ],
      },
      {
        label: '反对延长开放',
        basis: { ref: 4, quote: '馆员反对延长开放' },
        points: [{ text: '开两小时不用再招人', ref: 5, quote: '多开两小时需要再招人', kind: '理由' }],
      },
      { label: '应该延长开放', basis: { ref: 1, quote: '应该为大家延长图书馆' }, points: [] },
    ],
  };
  const rows = makeUnits(d.paragraphs),
    pre = validateMap(raw, d, rows);
  assert.equal(pre.sides.length, 2);
  assert.equal(pre.rejected, 2);
  assert.equal(pre.items.length, 4);
  const out = await analyze(
    d,
    { engine: 'api', model: 'offline fixture' },
    undefined,
    () => {},
    async (c, sy) => (sy.includes('整数评分') ? '[2,2,2,0]' : JSON.stringify(raw))
  );
  assert.equal(out.audited, true);
  assert.equal(out.mode, 'debate');
  assert.ok(!JSON.stringify(out).includes('不用再招人'));
  assert.ok(checkQuotes(d, out));
  assert.equal(out.sides[1].points[0].kind, '主张');
});
test('Conditional author conclusion cannot turn into two invented parties', async () => {
  const d = readText(
    '先付费还是先看样本？\n第一句，样本有多长？\n第二句，谁负责验收？\n我的答案是，没见到样本之前，我不会先答应固定价格。拿到样本以后，先把投入记录下来。',
    { title: '这份报价合理吗？' }
  );
  const q = quickMap(d);
  assert.equal(q.mode, 'single');
  assert.match(q.sides[0].label, /没见到样本之前/);
  const m = await analyze(
    d,
    { engine: 'api', model: 'test' },
    null,
    () => {},
    async () =>
      JSON.stringify({
        mode: 'debate',
        sides: [
          { label: '先付费', basis: { ref: 1, quote: '先付费还是先看样本' } },
          { label: '先看样本', basis: { ref: 4, quote: '没见到样本之前' } },
        ],
      })
  );
  assert.equal(m.mode, 'single');
  assert.match(m.sides[0].label, /没见到样本之前/);
  assert.ok(checkQuotes(d, m));
  assert.equal(m.sides[0].speaker, '作者');
});
test('Quoting a conclusion does not silence other speakers in a real debate', () => {
  const d = readText(
    '读者支持延长开放，因为夜晚可以看书。\n馆员反对延长开放，人手不够。\n我的答案是，先试行几周再判断。'
  );
  assert.equal(quickMap(d).mode, 'debate');
});
test('A refused, malformed or ungrounded model response is not treated as a map', async () => {
  assert.equal(parseJSON('<think>noise</think>\n{"one":"}"}').one, '}');
  await assert.rejects(
    analyze(
      fixture('四天工作制.md'),
      { engine: 'api' },
      null,
      () => {},
      async () => '{}'
    ),
    /原文定位/
  );
  const c = new AbortController();
  c.abort();
  await assert.rejects(
    analyze(
      fixture('四天工作制.md'),
      { engine: 'api' },
      c.signal,
      () => {},
      async () => '{}'
    ),
    { name: 'AbortError' }
  );
});
test('Long articles use bounded sections, preserve citations and do not include personal notes', async () => {
  const d = readText(
    '读者支持延长开放。因为晚上才有时间借书。\n' +
      '阅览室提供借书、还书和查询服务。这里还有专门的儿童读物。\n'.repeat(620),
    { title: '延长开放时间' }
  );
  let gather = 0;
  const out = await analyze(
    d,
    { engine: 'api', model: 'test' },
    null,
    () => {},
    async (c, sy, user) => {
      if (sy.includes('整数评分')) return '[2,2]';
      if (sy.includes('最多 16 个')) {
        gather++;
        assert.ok(user.length < 8200);
        return '[1,2]';
      }
      return JSON.stringify({
        mode: 'single',
        question: '是否延长开放？',
        sides: [
          {
            label: '支持延长开放',
            basis: { ref: 1, quote: '读者支持延长开放' },
            points: [{ text: '晚上才有时间借书', ref: 2, quote: '晚上才有时间借书' }],
          },
        ],
      });
    }
  );
  assert.ok(gather >= 2);
  assert.ok(checkQuotes(d, out));
  const notes = markdown({ doc: d, map: out, notes: { reason: '<img src=bad>', change: '自己核实。' } });
  assert.ok(!notes.includes('<img'));
  assert.match(notes, /自己核实/);
});

test('Sponsorship, software capabilities and technical requirements do not imply a stance', () => {
  for (const text of [
    '作为本次活动的支持单位，出版社提供了阅读材料。周五，读书会在社区大厅举办。',
    '该工具支持导入 Markdown 和 PDF 文档。点击文件，然后选择开始。',
    '报名要求是持本人有效证件。每周一图书馆向所有本区居民开放预约。',
    '与会代表介绍了产品支持团队。活动在下午两点结束。',
  ]) {
    const d = readText(text);
    const m = quickMap(d);
    assert.equal(m.mode, 'info', text);
    assert.ok(checkQuotes(d, m));
  }
  const school = readText('学生代表支持延长课间休息。教师反对延长课间休息，担心影响备课。');
  assert.equal(quickMap(school).mode, 'debate');
});
