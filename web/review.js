import { $, node, report } from './ui.js';
import {
  COMMENT_LIMIT,
  commentsFromFile,
  normalizeComments,
  parseCommentText,
  commentsFromFragment,
} from './comments.js';
import { fetchXDiscussion, sourceType } from './read.js';
import { mergeMaterials } from './material.js';

export function commentByline(comment, items) {
  const author = comment.by || '匿名读者';
  const parent = comment.parentId ? items.find((c) => c.id === comment.parentId) : null;
  return (
    (comment.isAuthor ? '作者 · ' : '') +
    author +
    (parent ? ' 回复 ' + (parent.by || '匿名读者') : comment.depth ? ' · 楼中楼' : '')
  );
}
export function initReview() {
  let source = null,
    items = [],
    cursor = '',
    skip = new Set(),
    controller = null,
    showDiscuss = false,
    readingFile = 0,
    fileBusy = false;
  const notify = (msg = '', good = false) => report('commentNotice', msg, good);
  const selected = () => items.filter((c) => !skip.has(c));
  function update() {
    if (!source) return;
    const count = items.length,
      chosen = count - skip.size;
    const x = items.filter((c) => c.via === 'X'),
      nested = x.filter((c) => c.depth).length;
    const type = sourceType(source.url);
    const scope = x.length
      ? 'X 直接回复 ' +
        (x.length - nested) +
        ' 条，楼中楼 ' +
        nested +
        ' 条。' +
        (count > x.length ? '另补充 ' + (count - x.length) + ' 条。' : '')
      : count
        ? '读到 ' + count + ' 条评论。'
        : '';
    const limited =
      type === 'wx'
        ? '未读到公开留言。可复制微信中可见的留言，或导入保存的页面。'
        : source.url
          ? '未读到公开评论。可能未公开或需要登录。'
          : '可以把读者的评论一起交给 AI 分析。';
    $('commentSummary').textContent = count
      ? scope + (chosen ? '已选 ' + chosen + ' 条参与分析。' : '本次仅分析正文。')
      : limited;
    $('replyCount').textContent = count ? String(count) : '';
    $('selectComments').checked = !!count && skip.size === 0;
    $('selectComments').indeterminate = chosen > 0 && chosen < count;
    $('selectAllRow').hidden = !count;
    $('moreComments').hidden = !cursor || count >= COMMENT_LIMIT;
    $('moreComments').disabled = !!controller;
    $('replyRows').hidden = !count;
    $('manageComments').textContent = showDiscuss
      ? $('writeComments').hidden
        ? '补充评论'
        : '查看正文'
      : count
        ? '查看并选择'
        : '补充评论';
    $('previewDiscussionPane').hidden = !showDiscuss;
    $('previewBodyPane').hidden = showDiscuss;
    $('previewDiscussion').setAttribute('aria-pressed', String(showDiscuss));
    $('previewBody').setAttribute('aria-pressed', String(!showDiscuss));
    $('editBody').hidden = showDiscuss;
  }
  function render() {
    const area = $('replyRows');
    area.replaceChildren();
    for (const c of items) {
      const row = node('label', 'reviewRow' + (c.depth ? ' nested' : ''));
      const tick = node('input');
      tick.type = 'checkbox';
      tick.checked = !skip.has(c);
      tick.onchange = () => {
        if (tick.checked) skip.delete(c);
        else skip.add(c);
        update();
      };
      const text = node('span', 'reviewContent');
      text.append(node('b', 'reviewAuthor', commentByline(c, items)), node('span', '', c.text));
      row.append(tick, text);
      area.append(row);
    }
    update();
  }
  function switchTo(comments, compose = false) {
    showDiscuss = comments;
    $('writeComments').hidden = !comments || (!!items.length && !compose && !$('manualComments').value);
    update();
    if (comments && compose) $('manualComments').focus();
  }
  function clear() {
    controller?.abort();
    controller = null;
    readingFile++;
    fileBusy = false;
    items = [];
    skip.clear();
    cursor = '';
    source = null;
    $('replyRows').replaceChildren();
    $('manualComments').value = '';
    $('commentFile').value = '';
    $('moreComments').textContent = '读取更多回复';
    notify();
  }
  function init(doc) {
    clear();
    source = doc;
    items = normalizeComments(doc.comments || []);
    cursor = doc.nextCursor || '';
    render();
    switchTo(false);
  }
  function append(rows, manual = true) {
    if (!rows.length) {
      notify('未找到可以加入的评论。请每行粘贴一条评论。');
      return false;
    }
    const before = items.length,
      excluded = new Set([...skip].map((c) => c.id));
    const combined = normalizeComments([...items, ...rows], '补充', 2100);
    if (combined.length > COMMENT_LIMIT && manual) {
      notify('这次最多收录 100 条评论，请分批补充。');
      return false;
    }
    const extra = Math.min(combined.length, COMMENT_LIMIT) - before;
    if (extra <= 0) {
      notify('这些评论已在列表中。');
      return false;
    }
    items = combined.slice(0, COMMENT_LIMIT);
    skip = new Set(items.filter((c) => excluded.has(c.id)));
    render();
    switchTo(true);
    $('replyRows').scrollTop = $('replyRows').scrollHeight;
    notify('新增 ' + extra + ' 条，已选中。你可以取消勾选。', true);
    return true;
  }
  function addDraft() {
    const ok = append(parseCommentText($('manualComments').value));
    if (ok) {
      $('manualComments').value = '';
      switchTo(true);
    }
    return ok;
  }
  $('previewBody').onclick = () => switchTo(false);
  $('previewDiscussion').onclick = () => switchTo(true);
  $('manageComments').onclick = () => {
    if (!showDiscuss) switchTo(true, !items.length);
    else if ($('writeComments').hidden) switchTo(true, true);
    else switchTo(false);
  };
  $('selectComments').onchange = () => {
    skip = $('selectComments').checked ? new Set() : new Set(items);
    render();
  };
  $('addComments').onclick = addDraft;
  $('chooseComments').onclick = () => $('commentFile').click();
  $('manualComments').addEventListener('paste', (e) => {
    const html = e.clipboardData?.getData('text/html');
    if (!html || html.length > 3000000) return;
    const t = document.implementation.createHTMLDocument('').createElement('template');
    t.innerHTML = html;
    const rows = commentsFromFragment(t.content, false);
    if (!rows.length) return;
    e.preventDefault();
    append(rows);
  });
  $('commentFile').onchange = () => {
    const file = $('commentFile').files[0];
    $('commentFile').value = '';
    addFile(file);
  };
  async function addFile(file) {
    if (!file || !source) return;
    const key = ++readingFile;
    fileBusy = true;
    try {
      const rows = await commentsFromFile(file);
      if (key === readingFile) append(rows);
    } catch (e) {
      if (key === readingFile) notify(e.message);
    } finally {
      if (key === readingFile) fileBusy = false;
    }
  }
  $('moreComments').onclick = async () => {
    if (controller || !cursor || !source?.url) return;
    const job = (controller = new AbortController());
    const btn = $('moreComments');
    btn.textContent = '正在读取…';
    update();
    notify();
    try {
      const older = items.filter((c) => c.via === 'X');
      const result = await fetchXDiscussion(source.url, job.signal, cursor, older);
      if (controller !== job) return;
      const { comments, nextCursor } = result.discussion;
      cursor = nextCursor === cursor ? '' : nextCursor;
      if (!append(comments, false)) {
        cursor = '';
        notify('接口未返回更多可用回复，之前的评论已保留。');
      }
    } catch {
      if (controller === job) notify('暂时无法获取下一页，已读到的评论仍然可用。');
    } finally {
      if (controller === job) {
        controller = null;
        btn.textContent = '读取更多回复';
        update();
      }
    }
  };
  return {
    init,
    clear,
    selected,
    addFile,
    pack(doc) {
      if (fileBusy) throw Error('正在读取评论文件，请稍候。');
      if (controller) throw Error('正在读取下一页评论，请稍候。');
      if ($('manualComments').value.trim()) {
        switchTo(true, true);
        if (addDraft()) notify('已加入补充的评论。请确认选择后再次点击生成。', true);
        return null;
      }
      return mergeMaterials(doc, selected());
    },
  };
}
