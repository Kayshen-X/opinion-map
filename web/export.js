import { materialLabel, replyLink, commentAt } from './material.js';
import { makePng, modeName } from './map.js';
import { questions, selected } from './thinking.js';
import { $, all, show, report } from './ui.js';
const md = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\\x60*_[\]~!|#])/g, '\\$1')
    .replace(/\r?\n/g, '  \n');
const own = (rec) => [selected(rec), rec.notes.reason, rec.notes.change];
export function markdown(rec) {
  const m = rec.map,
    d = rec.doc;
  const out = [
    '# ' + md(m.title),
    '',
    '**' + md(m.question) + '**',
    '',
    [modeName(m), md(m.engine), md(d.source), md(d.author)].filter(Boolean).join(' · '),
  ];
  if (d.url) out.push('', '[打开来源](<' + encodeURI(d.url).replace(/%25([A-Fa-f0-9]{2})/g, '%$1') + '>)');
  const cite = (p) => {
    const link = replyLink(commentAt(d, p.p));
    return md(materialLabel(d, p.p, true)) + (link ? ' [原回复](<' + link + '>)' : '') + '　' + md(p.quote);
  };
  if (d.comments?.length)
    out.push('', '正文与 ' + d.comments.length + ' 条所选评论。下方只列出地图引用的内容。');
  if (d.warnings.length || m.notes?.length)
    out.push('', '> ' + [...d.warnings, ...(m.notes || [])].map(md).join(' '));
  for (const [i, s] of m.sides.entries()) {
    out.push(
      '',
      '## ' + (i + 1) + '. ' + md(s.label),
      '',
      [s.speaker && !['原文', '文中'].includes(s.speaker) ? md(s.speaker) : '', md(s.claim)]
        .filter(Boolean)
        .join(' · ')
    );
    if (s.basis) out.push('', '> ' + cite(s.basis));
    for (const p of s.points) out.push('', '- ' + md(p.kind) + ' · ' + md(p.text), '', '  > ' + cite(p));
  }
  const q = questions(rec),
    values = own(rec);
  if (values.some((v) => v?.trim())) {
    out.push('', '## 我的思考');
    values.forEach((v, i) => {
      if (v?.trim()) out.push('', '### ' + q[i], '', md(v));
    });
  }
  out.push(
    '',
    '---',
    '',
    '[观点地图](https://kayshen-x.github.io/opinion-map/) · 段落号对应导入时的正文。',
    ''
  );
  return out.join('\n');
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.download = name;
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function initExport(current) {
  for (const b of all('button[data-out]'))
    b.onclick = async () => {
      const rec = current(),
        format = b.dataset.out;
      const name = '观点地图-' + rec.map.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').slice(0, 48);
      b.disabled = true;
      report('exportInfo');
      try {
        if (format === 'copy') {
          const value = own(rec)
            .filter((v) => v?.trim())
            .join('\n\n');
          if (!value) throw Error('还没有选择立场或写下想法。先去「我的思考」吧。');
          if (!navigator.clipboard) throw Error('当前浏览器不支持复制，请下载 Markdown 笔记。');
          await navigator.clipboard.writeText(value);
          report('exportInfo', '已复制你的选择和亲笔写下的内容。', true);
        } else {
          const blob =
            format === 'png'
              ? await makePng(rec)
              : new Blob([markdown(rec)], { type: 'text/markdown;charset=utf-8' });
          download(blob, name + '.' + format);
          report('exportInfo', '已准备好下载文件。', true);
        }
      } catch (e) {
        report(
          'exportInfo',
          e.name === 'NotAllowedError' ? '浏览器未允许复制。可以下载 Markdown 笔记。' : e.message
        );
      } finally {
        b.disabled = false;
      }
    };
  return () => {
    report('exportInfo');
    show('exportDlg');
  };
}
