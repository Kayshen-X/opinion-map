import { clean, clip, replyLink } from './material.js';
export const COMMENT_LIMIT = 100;
const compactId = (s) => (typeof s === 'string' || typeof s === 'number' ? clean(s).slice(0, 90) : '');
const uniqueKey = (c) => c.url || c.by + '\n' + c.text;
const blocked =
  /^(?:展开(?:更[多早])?(?:\d+条)?(?:回复|评论|留言)|没有更多了|暂无评论|查看全部评论|点击查看|发表评论|写留言|发布留言|说点什么|写评论|查看更多|评论已关闭|仅作者可见|该评论已删除|分享|转发|取消|删除|喜欢|点赞|回复|show more(?: replies)?|post your reply|view replies|reply|like)$/i;
export function normalizeComments(raw, via = '补充', max = COMMENT_LIMIT) {
  const list = [],
    seen = new Set(),
    ids = new Set();
  if (!Array.isArray(raw)) return list;
  for (const [index, v] of raw.slice(0, 2000).entries()) {
    if (list.length >= max) break;
    const item = typeof v === 'string' ? { text: v } : v;
    if (!item || typeof item !== 'object') continue;
    let source = item.text ?? item.content ?? item.body;
    if (typeof source !== 'string') continue;
    const text = clean(source);
    if (
      !text ||
      blocked.test(text) ||
      /^https?:\/\/\S+$/i.test(text) ||
      !/\p{L}|\p{N}|\p{Extended_Pictographic}/u.test(text)
    )
      continue;
    const author =
      item.by ??
      item.nick_name ??
      item.nickname ??
      item.user_name ??
      item.author?.name ??
      item.author_name ??
      item.author;
    const by = typeof author === 'string' ? clip(author, 48) : '';
    const c = {
      text,
      by,
      id: compactId(item.id) || via + '-' + (index + 1),
      parentId: compactId(item.parentId),
      isAuthor: item.isAuthor === true,
      depth: item.depth === 1 ? 1 : 0,
      url: replyLink(item),
      via: clip(item.via || via, 28),
    };
    const k = uniqueKey(c);
    if (seen.has(k)) continue;
    if (ids.has(c.id)) c.id = via + '-' + (index + 1) + '-copy';
    seen.add(k);
    ids.add(c.id);
    list.push(c);
  }
  return list;
}
export function parseCommentText(text, source = '手动补充') {
  const chunks = String(text).replace(/\r\n?/g, '\n').split('\n');
  const mapped = chunks.map((line) => {
    const content = clean(line).replace(/^(?:[-*+•>#] |\d+[.)、]\s?)/, '');
    const m = content.match(/^(@?[^\s：:\n!?！？。，,]{1,24})\s*[：:]\s*(.+)$/u);
    if (
      m &&
      !/^(?:https?|时间|来源|注意|原因|比如|观点|结论|例如|理由|因为|我的观点|我的理由|我认为)$/i.test(m[1])
    )
      return { by: m[1], text: m[2] };
    return { text: content };
  });
  return normalizeComments(mapped, source, 2000);
}
export function splitComments(raw) {
  const cut = raw.match(
    /(?:^|\n)[ \t]*(?:#{1,6}[ \t]*)?(?:评论区|读者评论|网友评论|全部评论|精选留言|精选评论|留言区|文章评论|评论|留言|comments|replies|reader comments)(?:[ \t]*[（(]?\d+[）)]?)?[：:]?[ \t]*\r?\n/i
  );
  if (!cut || !cut.index) return { body: raw, comments: [] };
  const body = raw.slice(0, cut.index).trim(),
    tail = raw.slice(cut.index + cut[0].length);
  const marked = /^[ \t]*(?:#|评论区|留言区|精选留言)/.test(cut[0].trim());
  if (!body || !tail.trim() || (!marked && !/(?:^|\n)\s*(?:[-*+>]\s|@?[^\s：:]{1,20}[：:])/.test(tail)))
    return { body: raw, comments: [] };
  return { body, comments: parseCommentText(tail, '随文评论') };
}
// Never treat the reply counter or the ancestor thread as a transcript.
export function xConversation(data, rootId, existing = []) {
  const root = data?.status || data?.tweet;
  if (!root || String(root.id) !== String(rootId) || !Array.isArray(data.replies)) return null;
  const authorId = String(root.author?.id || ''),
    rootName = String(root.author?.screen_name || '').toLowerCase();
  const known = new Set([String(rootId), ...existing.map((c) => c.id)]);
  const candidates = new Map();
  for (const item of data.replies) {
    const id = compactId(item?.id);
    if (!/^\d{1,22}$/.test(id) || known.has(id) || item?.author?.protected === true) continue;
    const parent = compactId(
      item?.replying_to?.status ?? item?.replying_to_status ?? item?.in_reply_to_status_id_str
    );
    if (!parent || parent === id) continue;
    candidates.set(id, { item, parent });
  }
  const inside = new Set(known);
  for (let step = 0; step < Math.min(candidates.size, 32); step++) {
    const start = inside.size;
    for (const [id, v] of candidates) if (inside.has(v.parent)) inside.add(id);
    if (start === inside.size) break;
  }
  const added = [];
  for (const [id, { item, parent }] of candidates) {
    if (!inside.has(id) || typeof item.text !== 'string') continue;
    const handle = String(item.author?.screen_name || '');
    const name = /^[a-zA-Z0-9_]{1,15}$/.test(handle) ? handle : '';
    const text = clean(item.text);
    if (!text.replace(/https?:\/\/t\.co\/\w+|@\w+/gi, '').trim()) continue;
    const isAuthor =
      authorId && item.author?.id
        ? String(item.author.id) === authorId
        : !!name && name.toLowerCase() === rootName;
    added.push({
      id,
      by: name ? '@' + name : clean(item.author?.name),
      text,
      parentId: parent === String(rootId) ? '' : parent,
      url: 'https://x.com/' + (name || 'i') + '/status/' + id,
      isAuthor,
      depth: parent === String(rootId) ? 0 : 1,
      via: 'X',
    });
  }
  const comments = normalizeComments([...existing, ...added], 'X');
  const cursor = data.cursor?.bottom;
  return {
    comments,
    nextCursor:
      comments.length < COMMENT_LIMIT && typeof cursor === 'string' && cursor.length < 3500 ? cursor : '',
    commentFeed: 'X 公开会话',
  };
}
function commentsInStructuredData(root) {
  const out = [];
  function collect(obj, level = 0) {
    if (!obj || level > 10 || out.length >= 200) return;
    if (Array.isArray(obj)) {
      for (const v of obj.slice(0, 250)) collect(v, level + 1);
      return;
    }
    if (typeof obj !== 'object') return;
    if ([obj['@type']].flat().some((kind) => /(?:^|\/)Comment$/.test(String(kind))))
      out.push({ by: obj.author?.name || obj.author, text: obj.text || obj.description || obj.articleBody });
    for (const key of [
      '@graph',
      'mainEntity',
      'comment',
      'comments',
      'itemListElement',
      'item',
      'suggestedAnswer',
      'acceptedAnswer',
    ])
      if (obj[key]) collect(obj[key], level + 1);
  }
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    if (script.textContent.length > 1000000) continue;
    try {
      collect(JSON.parse(script.textContent));
    } catch {}
  }
  return out;
}
export function parseCommentJSON(value, via = '评论文件') {
  const items = Array.isArray(value)
    ? value
    : value?.comments ||
      value?.comment ||
      value?.elected_comment ||
      value?.comment_list ||
      value?.replies ||
      value?.data?.comments ||
      value?.data?.list ||
      value?.data;
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const item of items.slice(0, 500)) {
    if (typeof item === 'string') {
      out.push({ text: item, via });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const id = compactId(item.id || item.content_id || item.comment_id) || via + '-' + (out.length + 1);
    out.push({
      ...item,
      id,
      via,
      by: item.by ?? item.nick_name ?? item.author?.name ?? item.user?.name ?? item.author?.screen_name,
    });
    const nested =
      item.reply?.reply_list ||
      item.reply?.replyList ||
      item.replies ||
      item.reply_list ||
      (item.reply?.content ? [{ ...item.reply, isAuthor: true }] : []);
    if (Array.isArray(nested))
      for (const r of nested.slice(0, 100)) {
        if (typeof r === 'object' && r)
          out.push({ ...r, via, depth: 1, parentId: id, isAuthor: r.is_author === true || r.is_author === 1 });
      }
  }
  return normalizeComments(out, via, 2000);
}
const rowsSelector = [
  '[itemtype$="/Comment"]',
  '[itemprop="comment"]',
  '.comment-item',
  '.comment_item',
  '.comment__item',
  '.comment-list .comment',
  '.commentlist .comment',
  '#comments .comment',
  '.comments .comment',
  '.wp-block-comment-template > li',
  '.weui-comment',
  '.weui-comment__item',
  '.wx_comment_item',
  '.js_comment_item',
  '.rich_media_comment_item',
  '.js_comment_content_item',
  '#js_comment_list > li',
  '.discuss-item',
  '.reply-item',
  '[data-comment-id]',
].join(',');
const authorSelector =
  '[itemprop="author"] [itemprop="name"],[itemprop="author"],.comment-author,.comment_author,.comment-author-name,.comment-nickname,.comment_user,.weui-comment__nickname,.wx_comment_nickname,.nickname,.nick_name,.nick-name,.fn,.user-name,.username,.author,.wp-block-comment-author-name';
const contentSelector =
  '[itemprop="text"],[itemprop="commentText"],.comment-content,.comment_content,.comment__content,.comment-text,.comment_text,.wx_comment_content,.weui-comment__content,.weui-comment__text,.js_comment_content,.comment-body .content,.reply-content,.reply-text,.comment-body,.wp-block-comment-content,.content,.text,blockquote,p';
// Operates only on detached, untrusted markup. No nodes are attached to the live page.
export function commentsFromFragment(root, strip = true) {
  const rows = commentsInStructuredData(root);
  const wx = !!root.querySelector('#js_content,#activity-name,.weui-comment,.wx_comment_item');
  if (wx) {
    for (const s of root.querySelectorAll('script')) {
      const m = s.textContent.match(/\bpreload_comment_list\s*=\s*['"](\[[^\n]*?\]|\{[^\n]*?\})['"]\s*;/);
      if (m)
        try {
          rows.push(
            ...parseCommentJSON(
              JSON.parse(m[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&')),
              '公众号留言'
            )
          );
        } catch {}
    }
  }
  const posts = [...root.querySelectorAll('article[data-testid="tweet"]')].slice(0, 120);
  if (posts.length > 1)
    for (const post of posts.slice(1)) {
      const text = post.querySelector('[data-testid="tweetText"]')?.textContent,
        by = post.querySelector('[data-testid="User-Name"]')?.textContent?.match(/@[a-zA-Z0-9_]{1,15}/)?.[0];
      if (text) rows.push({ text, by, via: 'X 存档' });
      if (strip) post.remove();
    }
  const elements = [...root.querySelectorAll(rowsSelector)].slice(0, 250);
  const ids = new Map(elements.map((el, i) => [el, 'html-' + (i + 1)]));
  for (const el of elements) {
    if (el.closest('template,script,style,[hidden],[aria-hidden=true],form')) continue;
    const copy = el.cloneNode(true);
    copy
      .querySelectorAll(
        rowsSelector +
          ',script,style,noscript,button,svg,time,nav,footer,[aria-hidden=true],[hidden],.comment-meta time,.comment-reply-link,.comment-reply-title'
      )
      .forEach((c) => c.remove());
    const by = copy.querySelector(authorSelector)?.textContent || '';
    copy.querySelectorAll(authorSelector + ', .comment-meta,.metadata,.actions').forEach((c) => c.remove());
    const body = copy.querySelector(contentSelector);
    const text = clean((body || copy).textContent);
    const parent = el.parentElement?.closest(rowsSelector);
    if (text) rows.push({ id: ids.get(el), by, text, depth: parent ? 1 : 0, parentId: ids.get(parent) || '' });
  }
  if (strip)
    for (const e of root.querySelectorAll(
      rowsSelector +
        ',#comments,.comments,#js_comment_list,.comment-list,.commentlist,.wp-block-comment-template'
    ))
      e.remove();
  return normalizeComments(rows, wx ? '公众号留言' : '网页评论');
}
export async function commentsFromFile(file) {
  if (!file || !file.size) throw Error('请选择含评论的文件。');
  if (file.size > 14 * 1024 * 1024) throw Error('评论文件最大 14 MB。');
  const raw = (await file.text()).replace(/^\ufeff/, '');
  let rows;
  if (/\.json$/i.test(file.name)) {
    try {
      rows = parseCommentJSON(JSON.parse(raw));
    } catch {
      throw Error('无法解析评论 JSON，请检查文件格式。');
    }
  } else if (/\.html?$/i.test(file.name)) {
    const template = document.implementation.createHTMLDocument('').createElement('template');
    template.innerHTML = raw;
    rows = commentsFromFragment(template.content, false);
  } else rows = parseCommentText(raw, '评论文件');
  if (!rows?.length) throw Error('没有识别到可用评论。可以复制页面里的评论文字，一条一行。');
  return rows;
}
