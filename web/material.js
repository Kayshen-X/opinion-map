export const clean = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
export const clip = (value, n) => {
  const chars = [...clean(value)];
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : chars.join('');
};

export const bodyCount = (doc) => (Number.isInteger(doc.bodyCount) ? doc.bodyCount : doc.paragraphs.length);
export const articleBody = (doc) => doc.paragraphs.slice(0, bodyCount(doc));
export const commentAt = (doc, p) => (p >= bodyCount(doc) ? doc.comments?.[p - bodyCount(doc)] : undefined);
export const commentNo = (doc, p) => p - bodyCount(doc) + 1;
export function materialLabel(doc, p, includeName = false) {
  const c = commentAt(doc, p);
  if (!c) return '第 ' + (p + 1) + ' 段';
  return (
    '评论 ' + commentNo(doc, p) + (includeName ? ' · ' + (c.isAuthor ? '作者回复' : c.by || '匿名读者') : '')
  );
}
export function replyLink(comment) {
  if (!comment || typeof comment.url !== 'string') return '';
  try {
    const u = new URL(comment.url);
    return u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      /^(?:www\.)?(?:twitter|x)\.com$/.test(u.hostname) &&
      /^\/[a-z0-9_]{1,15}\/status\/\d{1,22}\/?$/i.test(u.pathname)
      ? u.origin + u.pathname
      : '';
  } catch {
    return '';
  }
}
export function mergeMaterials(doc, comments) {
  const paragraphs = articleBody(doc),
    bodyCount = paragraphs.length;
  const items = comments.map(({ by, id, text, parentId, depth, url, isAuthor, via }) => ({
    by,
    id,
    text,
    parentId,
    depth,
    url: replyLink({ url }),
    isAuthor,
    via,
  }));
  const total = doc.chars + items.reduce((s, c) => s + c.text.length, 0);
  if (total > 80000)
    throw Error('正文和评论合计 ' + total.toLocaleString() + ' 字，超过 8 万字。请减少选中的评论或缩短正文。');
  if (items.length > 100) throw Error('一次最多分析 100 条评论，请调整选择。');
  const { nextCursor, commentFeed, ...base } = doc;
  return {
    ...base,
    paragraphs: paragraphs.concat(items.map((c) => c.text)),
    bodyCount,
    comments: items,
    commentChars: total - doc.chars,
  };
}
