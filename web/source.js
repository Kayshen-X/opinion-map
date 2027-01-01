import { node, $, show, button } from './ui.js';
import { publicUrl } from './read.js';
export function initSource(current) {
  const body = $('readBody'),
    search = $('sourceSearch'),
    match = $('matchCount');
  let found = [],
    index = 0,
    spot = null,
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
    found = [];
    index = 0;
    for (const [p, str] of d.paragraphs.entries()) {
      const row = node('p', 'srcParagraph');
      row.append(node('span', 'paragraphN', String(p + 1)));
      const t = node('span', 'srcText');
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
    match.textContent = word ? (found.length ? '' : '未找到') : spot ? '第 ' + (spot.p + 1) + ' 段' : '';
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
  return (pt = null) => {
    const d = current().doc;
    spot = pt;
    search.value = '';
    $('sourceHeading').textContent = d.title;
    $('sourceInfo').textContent = [
      d.source,
      d.author,
      d.chars.toLocaleString() + ' 字',
      d.paragraphs.length + ' 段',
    ]
      .filter(Boolean)
      .join(' · ');
    $('visit').hidden = true;
    if (d.url) {
      try {
        $('visit').href = publicUrl(d.url).href;
        $('visit').hidden = false;
      } catch {}
    }
    show('sourceDlg');
    draw();
  };
}
