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
import { makeUnits, point, validateMap, checkQuotes, parseJSON, analyze } from '../web/analysis.js';
import { markdown } from '../web/export.js';

const raw = (name) =>
  readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8')
    .split('\n')
    .filter((x) => x && !x.startsWith('#'));
const fixture = (name) => makeDocument(raw(name), { title: '议题讨论' });
for (const name of ['校刊辩论-大学课堂.md', '四天工作制.md', '只陈述一方.txt', '社区通知.txt']) {
  test('Evidence remains byte-for-byte addressable in ' + name, () => {
    const d = fixture(name),
      all = makeUnits(d.paragraphs);
    const m = {
      sides: [{ label: 'fixture', basis: point(all[0], '主张'), points: all.map((row) => point(row, row.s)) }],
    };
    assert.ok(checkQuotes(d, m));
    m.sides[0].points[0].quote += '假';
    assert.equal(checkQuotes(d, m), false);
  });
}
test('A missing model or the removed keyword engine cannot generate a map', async () => {
  for (const engine of ['quick', 'unset', undefined, 'unknown']) {
    await assert.rejects(
      analyze(
        fixture('只陈述一方.txt'),
        { engine },
        null,
        () => {},
        () => {
          throw Error('should not call the runner');
        }
      ),
      /连接 AI/
    );
  }
});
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
test('A personal conclusion alone cannot turn a broken model reply into a map', async () => {
  const d = readText('我的答案是，没见到样本之前，我不会先答应固定价格。');
  await assert.rejects(
    analyze(
      d,
      { engine: 'api', model: 'fixture' },
      null,
      () => {},
      async () => '{}'
    ),
    /原文定位/
  );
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

test('An author conclusion does not silence other participants', async () => {
  const d = readText(
    '读者支持延长开放，因为夜晚可以看书。\n馆员反对延长开放，人手不够。\n我的答案是，先试行几周再判断。'
  );
  const sides = [
    { label: '支持延长开放', basis: { ref: 1, quote: '支持延长开放' } },
    { label: '反对延长开放', basis: { ref: 2, quote: '反对延长开放' } },
  ];
  const result = await analyze(
    d,
    { engine: 'api', model: 'fixture' },
    null,
    () => {},
    async (c, sys) => (sys.includes('整数评分') ? '[2,2]' : JSON.stringify({ mode: 'debate', sides }))
  );
  assert.equal(result.mode, 'debate');
  assert.equal(result.sides.length, 2);
});
