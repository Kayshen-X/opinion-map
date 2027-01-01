import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, materialUnits, checkQuotes, validateMap } from '../web/analysis.js';
import { articleBody, bodyCount, mergeMaterials, materialLabel, replyLink } from '../web/material.js';
import { parseCommentText, parseCommentJSON, xConversation, normalizeComments } from '../web/comments.js';
import { readText, readLink } from '../web/read.js';
import { markdown } from '../web/export.js';

const body = '我主张社区图书馆延长开放，因为居民下班后才有时间借书。';
const discussion =
  '读者甲：我反对每天延长开放，因为晚班人手不足。\n读者乙：建议先试行一个月，再决定是否长期延长。';
const make = () => mergeMaterials(readText(body, { title: '延长开放吗？' }), parseCommentText(discussion));
const frame = { id: '42', text: body, author: { screen_name: 'library', id: '8' }, replies: 68 };
const post = (id, ref, text, author = 'reader') => ({
  id,
  text,
  author: { screen_name: author, id: author === 'library' ? '8' : '2' },
  replying_to: { status: ref },
});
const x = {
  status: frame,
  thread: [frame, post('73', '13', '这条是上游回复。')],
  replies: [
    post('13', '5', '这是楼中楼。', 'library'),
    post('5', '42', '我希望按周试行。'),
    post('5', '42', '重复的同一条。'),
    post('7', '88', '其他帖的回复。'),
    post('8', '9', '循环'),
    post('9', '8', '循环'),
    post('1', '42', 'https://t.co/a'),
    { ...post('2', '42', 'hidden'), author: { protected: true } },
  ],
  cursor: { bottom: 'page-2' },
};

test('Public conversation checks root, parent chain, author, duplicates and external links', () => {
  const d = xConversation(x, '42');
  assert.equal(xConversation(x, '43'), null);
  assert.equal(xConversation({ status: frame }, '42'), null);
  assert.equal(d.comments.length, 2);
  const reply = d.comments.find((r) => r.id === '13');
  assert.equal(reply.depth, 1);
  assert.equal(reply.parentId, '5');
  assert.equal(reply.isAuthor, true);
  assert.equal(d.comments.find((r) => r.id === '5').depth, 0);
  assert.equal(d.nextCursor, 'page-2');
  assert.equal(replyLink(reply), 'https://x.com/library/status/13');
  assert.equal(replyLink({ url: 'javascript:alert(5)' }), '');
  assert.equal(replyLink({ url: 'https://x.com.example.org/library/status/13' }), '');
  assert.equal(replyLink({ url: 'https://x.com/user/status/12?token=a' }), '');
  const more = xConversation(
    { ...x, replies: [post('77', '13', '又一条回复'), post('5', '42', '重复')] },
    '42',
    d.comments
  );
  assert.equal(more.comments.length, 3);
});
test('X uses public conversation first, then a count-only status on reader failure', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options]);
    if (calls.length === 2) return new Response('unavailable', { status: 503 });
    return Response.json(calls.length === 1 ? x : { status: frame });
  });
  const a = await readLink('https://x.com/reader/status/42?s=1', { reader: true });
  assert.equal(a.comments.length, 2);
  assert.equal(a.nextCursor, 'page-2');
  const b = await readLink('https://x.com/reader/status/42', { reader: true });
  assert.equal(b.comments.length, 0);
  assert.equal(b.paragraphs[0], body);
  assert.deepEqual(
    calls.map((x) => x[0].split('/').slice(-2).join('/')),
    ['conversation/42', 'conversation/42', 'status/42']
  );
  for (const [, o] of calls) {
    assert.equal(o.credentials, 'omit');
    assert.ok(!o.headers?.Authorization);
  }
});
test('Text, exported WeChat replies and comment limits are handled separately from the article', () => {
  const d = readText(body + '\n评论区\n' + discussion, { mode: 'txt' });
  assert.deepEqual(d.paragraphs, [body]);
  assert.equal(d.comments.length, 2);
  const c = parseCommentJSON({
    elected_comment: [
      {
        nick_name: '甲',
        content: '我有个问题。',
        reply: { reply_list: [{ nick_name: '编辑', is_author: 1, content: '这是给你的回答。' }] },
      },
    ],
  });
  assert.equal(c.length, 2);
  assert.equal(c[1].depth, 1);
  assert.ok(c[1].isAuthor);
  assert.equal(
    normalizeComments([{ by: '作者', text: '同一条' }, { by: '作者', text: '同一条' }, '展开回复']).length,
    1
  );
  const merged = mergeMaterials(d, c);
  assert.equal(bodyCount(merged), 1);
  assert.deepEqual(articleBody(merged), [body]);
  assert.equal(materialLabel(merged, 1, true), '评论 1 · 甲');
  assert.equal(mergeMaterials(merged, []).paragraphs.length, 1);
  assert.throws(
    () =>
      mergeMaterials(
        d,
        Array.from({ length: 101 }, (_, i) => ({ text: 'hello' + i }))
      ),
    /100/
  );
  assert.throws(() => mergeMaterials(d, [{ text: '太长'.repeat(50000) }]), /8 万字/);
});
test('Model sees only numbered voices and selected content. Evidence can be traced back after export.', async () => {
  const d = make(),
    prompts = [];
  const result = await analyze(
    d,
    { engine: 'api', model: 'fixture' },
    null,
    () => {},
    async (c, sy, user) => {
      prompts.push(user);
      if (sy.includes('整数评分')) return '[2,2,2,2]';
      return JSON.stringify({
        mode: 'debate',
        question: '图书馆应当延长开放吗？',
        sides: [
          {
            label: '支持延长开放',
            basis: { ref: 1, quote: '图书馆延长开放' },
            points: [{ text: '下班后能借书', ref: 1, quote: '居民下班后才有时间借书' }],
          },
          {
            label: '反对每天延长开放',
            who: '伪造的名称',
            basis: { ref: 2, quote: '我反对每天延长开放' },
            points: [{ text: '晚班人手不足', ref: 2, quote: '晚班人手不足' }],
          },
        ],
      });
    }
  );
  assert.match(prompts[0], /\[2\] 【评论1·发言人1】/);
  assert.equal(
    prompts.some((v) => v.includes('读者甲') || v.includes('读者乙')),
    false
  );
  assert.equal(result.mode, 'debate');
  assert.equal(result.sides[1].speaker, '读者甲');
  assert.equal(result.sides[1].basis.comment, 1);
  assert.equal(result.sides[1].points[0].comment, 1);
  assert.equal(checkQuotes(d, result), true);
  const note = markdown({ doc: d, map: result, notes: {} });
  assert.match(note, /第 1 段/);
  assert.match(note, /评论 1 · 读者甲/);
  assert.ok(!note.includes('伪造的名称'));
  assert.ok(!note.includes('读者乙'));
});
test('A bad reference cannot move a quote between two speakers', () => {
  const d = make(),
    units = materialUnits(d);
  assert.equal(
    validateMap(
      { mode: 'single', sides: [{ label: '反对延长开放', basis: { ref: 1, quote: '反对每天延长开放' } }] },
      d,
      units
    ),
    null
  );
});
test('A comment does not override an explicit conclusion in the article', async () => {
  const d = mergeMaterials(
    readText('我的答案是，未确认场地之前，我不会先承诺开放。要先核实消防要求。', { title: '是否马上开放？' }),
    parseCommentText('小李：我的答案是，应该立即开放，因为大家没有地方学习。')
  );
  const result = await analyze(
    d,
    { engine: 'api', model: 'test' },
    null,
    () => {},
    async (c, sy) => {
      if (sy.includes('整数评分')) return '[2,2]';
      return JSON.stringify({
        mode: 'debate',
        sides: [
          { label: '暂不承诺开放', basis: { ref: 1, quote: '我不会先承诺开放' } },
          { label: '应该立即开放', basis: { ref: 3, quote: '应该立即开放' } },
        ],
      });
    }
  );
  assert.match(result.sides[0].label, /未确认场地之前/);
  assert.equal(result.sides[1].speaker, '小李');
  assert.equal(result.sides[1].basis.comment, 1);
  assert.ok(checkQuotes(d, result));
});
