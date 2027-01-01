import { bodyCount, commentAt, materialLabel, replyLink } from './material.js';
import { commentByline } from './review.js';
import { node, $, show, button } from './ui.js';
import { publicUrl } from './read.js';
export function initSource(current) {
  const body = $('readBody'),
    search = $('sourceSearch'),
    match = $('matchCount');
  let found = [],
    index = 0,
    spot = null,
    inComments = false,
    scheduled;
  function jump(n) {
    if (!found.length) return;
    if (found[index]) found[index].classList.remove('target');
    index = (n + found.length) % found.length;
    match.textContent = index + 1 + ' / ' + found.length + (found.length >= 2000 ? '+' : '');
    const el = found[index];
    el.classList.add('target');
    requestAnimationFrame(() => {
      if (el.isConnected) el.scrollIntoView({ block: 'center' });
    });
  }
  const prev = button('iconBtn', '', () => jump(index - 1), 'ChevronUp');
  const next = button('iconBtn', '', () => jump(index + 1), 'ChevronDown');
  prev.setAttribute('aria-label', '上一处');
  next.setAttribute('aria-label', '下一处');
  match.after(prev, next);
  function draw() {
    const d = current().doc,
      term = search.value.trim(),
      word = term.toLowerCase();
    const f = document.createDocumentFragment();
    const selected = commentAt(d, spot?.p);
    const link = (inComments ? replyLink(selected) : '') || d.url;
    $('visit').hidden = true;
    if (link)
      try {
        $('visit').href = publicUrl(link).href;
        $('visit').firstChild.nodeValue = inComments && replyLink(selected) ? '打开原回复 ' : '打开来源 ';
        $('visit').hidden = false;
      } catch {}
    $('sourceBodyTab').setAttribute('aria-pressed', String(!inComments));
    $('sourceCommentTab').setAttribute('aria-pressed', String(inComments));
    search.placeholder = inComments ? '在评论中查找' : '在原文中查找';
    $('srcTitle').textContent = inComments ? '评论区' : '文章原文';
    found = [];
    index = 0;
    for (const [p, str] of d.paragraphs.entries()) {
      const comment = commentAt(d, p);
      if (!!comment !== inComments) continue;
      const row = node('p', 'srcParagraph' + (comment ? ' srcComment' : ''));
      row.append(node('span', 'paragraphN', String(comment ? p - bodyCount(d) + 1 : p + 1)));
      const t = node('span', 'srcText');
      if (comment) {
        const heading = node('span', 'commentHead');
        heading.append(node('b', 'reviewAuthor', commentByline(comment, d.comments)));
        if (replyLink(comment)) {
          const a = node('a', 'smallLink', '原回复 ↗');
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.href = replyLink(comment);
          heading.append(a);
        }
        t.append(heading);
      }
      let start = 0;
      function mark(i, len) {
        t.append(document.createTextNode(str.slice(start, i)));
        const tag = node('mark', '', str.slice(i, i + len));
        t.append(tag);
        found.push(tag);
        start = i + len;
      }
      if (word) {
        const lower = str.toLowerCase();
        for (let i = lower.indexOf(word); i !== -1 && found.length < 2000; i = lower.indexOf(word, start))
          mark(i, term.length);
      } else if (spot && p === spot.p) {
        row.classList.add('anchored');
        mark(spot.start, spot.quote.length);
      }
      if (start < str.length) t.append(document.createTextNode(str.slice(start)));
      row.append(t);
      f.append(row);
    }
    body.replaceChildren(f);
    body.scrollTop = 0;
    match.textContent = word
      ? found.length
        ? ''
        : '未找到'
      : spot && !!commentAt(d, spot.p) === inComments
        ? materialLabel(d, spot.p)
        : '';
    prev.hidden = next.hidden = !(word && found.length > 1);
    if (!word && spot && found.length)
      requestAnimationFrame(() => found[0]?.scrollIntoView({ block: 'center' }));
    if (word) jump(0);
  }
  search.oninput = () => {
    clearTimeout(scheduled);
    scheduled = setTimeout(draw, 95);
  };
  search.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      jump(index + (e.shiftKey ? -1 : 1));
    }
  };
  $('sourceDlg').addEventListener('close', () => {
    clearTimeout(scheduled);
    found = [];
    spot = null;
    body.replaceChildren();
    search.value = '';
    $('visit').removeAttribute('href');
  });
  function switchTab(value) {
    clearTimeout(scheduled);
    search.value = '';
    inComments = value;
    draw();
  }
  $('sourceBodyTab').onclick = () => switchTab(false);
  $('sourceCommentTab').onclick = () => switchTab(true);
  return (pt = null, comments = false) => {
    const d = current().doc;
    spot = pt;
    inComments = !!d.comments?.length && (comments || !!commentAt(d, pt?.p));
    $('sourceTabs').hidden = !d.comments?.length;
    $('sourceCommentTab').querySelector('span').textContent = String(d.comments?.length || 0);
    search.value = '';
    $('sourceHeading').textContent = d.title;
    $('sourceInfo').textContent = [
      d.source,
      d.author,
      d.chars.toLocaleString() + ' 字',
      bodyCount(d) + ' 段',
      d.comments?.length ? d.comments.length + ' 条评论' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    show('sourceDlg');
    draw();
  };
}
