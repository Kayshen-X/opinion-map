import { initUI, $, all, node, button, icon, show } from './ui.js';
import { CanvasMap, modeName } from './map.js';
import { Thinking } from './thinking.js';
import { demo } from './samples.js';
import { initSettings, detectLocal, config, aiReady } from './settings.js';
import { initImport } from './importer.js';
import { Library } from './records.js';
import { initSource } from './source.js';
import { initExport } from './export.js';
import { clip, bodyCount } from './material.js';

initUI();
const library = new Library(),
  ws = $('workspace'),
  phone = matchMedia('(max-width: 820px)');
const localReady = detectLocal(),
  recordsReady = library.load();
let rec,
  active = null;
const source = initSource(() => rec);
const take = initExport(() => rec);
const canvas = new CanvasMap(
  $('diagram'),
  $('smallTree'),
  (type, i, j) => (type === 'root' ? source() : pick(i, j)),
  (ratio) => {
    $('zoomValue').textContent = Math.round(100 * ratio) + '%';
  }
);
function save(delay = false) {
  library.update(rec, delay);
}
const thought = new Thinking($('thought'), {
  source,
  dismiss,
  pick,
  export: take,
  save,
  remember: () => library.remember,
});
async function requireAI(resume) {
  if (!aiReady()) await localReady;
  if (aiReady()) {
    resume();
    return;
  }
  if (!$('settingsDlg').open) settings(resume);
}
const importer = initImport((next) => {
  install(next);
  save();
}, requireAI);
const settings = initSettings(library, () => {
  importer.refresh();
  if (library.remember && rec) save();
  if (rec && !active) thought.show(rec);
  if (rec) updateBanner();
});
function mobile(panel, home = true) {
  ws.dataset.mobile = panel;
  for (const b of all('[data-panel]')) b.setAttribute('aria-pressed', String(b.dataset.panel === panel));
  if (phone.matches && home) window.scrollTo(0, 0);
  if (panel === 'map') canvas.layout();
}
function focus(on) {
  ws.classList.toggle('fullMap', on);
  const b = $('focus');
  b.replaceChildren(icon(on ? 'Minimize' : 'Maximize'), node('span', '', on ? '退出' : '全屏'));
  b.title = on ? '退出全屏（Esc）' : '只看地图';
  b.setAttribute('aria-pressed', String(on));
  canvas.layout();
}
function pick(i, j) {
  if (!rec.map.sides[i]) return;
  active = { i, j };
  if (ws.classList.contains('fullMap')) focus(false);
  canvas.show(rec, active);
  thought.evidence(i, j);
  mobile('think');
}
function dismiss() {
  active = null;
  canvas.show(rec);
  thought.show(rec);
  mobile('map', phone.matches);
}
// Keep comments visible even when none of them makes a separate argument.
let excerptIndex = 0;
function showExcerpt(offset = 0) {
  const items = rec.doc.comments;
  if (!items?.length) return;
  excerptIndex = (excerptIndex + offset + items.length) % items.length;
  const item = items[excerptIndex];
  $('excerptText').textContent = (item.isAuthor ? '作者回复　' : item.by ? item.by + '　' : '') + item.text;
  $('excerptNumber').textContent = excerptIndex + 1 + ' / ' + items.length;
  $('prevExcerpt').hidden = $('nextExcerpt').hidden = items.length === 1;
}
$('openExcerpt').onclick = () => {
  const d = rec.doc;
  source({ p: bodyCount(d) + excerptIndex, start: 0, quote: d.comments[excerptIndex].text });
};
$('prevExcerpt').onclick = () => showExcerpt(-1);
$('nextExcerpt').onclick = () => showExcerpt(1);
function updateBanner() {
  const settingsEntry = document.querySelector('.nav [data-action=settings]');
  settingsEntry.classList.toggle('usesModel', aiReady());
  settingsEntry.querySelector('span').textContent = aiReady() ? '设置' : '连接 AI';
  const gateway =
    config.engine === 'api'
      ? '当前模型 ' + config.model
      : config.engine === 'local'
        ? '本机 Qwen3 4B'
        : '导入前请连接 AI';
  settingsEntry.title = '设置模型和阅读偏好 · ' + gateway;
  if (rec)
    $('phoneThink').replaceChildren(
      document.createTextNode(rec.map.mode === 'debate' ? '我来选边' : '我的思考'),
      icon('ArrowRight')
    );
  const { doc: d, map: m, demo: isDemo } = rec;
  const n = d.comments?.length || 0;
  $('discussionLink').hidden = !n;
  $('discussionLink').querySelector('span').textContent = n + ' 条评论';
  $('origin').textContent = clip(d.source, n ? 11 : 18);
  $('articleTitle').textContent = m.title;
  $('articleTitle').title = m.title;
  $('articleTitle').classList.toggle('long', m.title.length > 25);
  $('analysisBadge').hidden = !!isDemo;
  $('analysisBadge').textContent =
    (m.quick ? '旧版记录' : m.verbatim ? '作者原句' : '模型分析') + ' · ' + modeName(m);
  $('redo').hidden = !!isDemo && !aiReady();
  $('articleHint').hidden = true;
  const citedComments = new Set(
    m.sides
      .flatMap((s) => [s.basis, ...s.points])
      .map((p) => p?.comment)
      .filter(Boolean)
  );
  $('replyStrip').hidden = !n || !!citedComments.size;
  if (!$('replyStrip').hidden) showExcerpt();
  if (!isDemo && (m.mode !== 'debate' || m.quick || !m.audited || n)) {
    const hints = [];
    if (n)
      hints.push(
        '已纳入 ' + n + ' 条评论。' + (citedComments.size ? '气泡标出评论依据。' : '下方可翻看评论原话。')
      );
    if (m.mode === 'info') hints.push('未识别到明确争论，先列出原文要点。');
    if (m.mode === 'single') hints.push('目前只找到一方的主张。');
    if (m.quick) hints.push('这是过去保存的记录，尚未经过 AI 分析。');
    else if (m.verbatim) hints.push('已保留作者明示的结论与前提。');
    else if (!m.audited) hints.push('语义复核未完成，请对照原文。');
    $('articleHint').replaceChildren(document.createTextNode(hints.join('')));
    if (m.quick)
      $('articleHint').append(
        button('smallLink', '用 AI 重新分析', () => importer.again(rec.doc), 'RefreshCw')
      );
    $('articleHint').hidden = false;
  }
}
function install(next) {
  rec = next;
  excerptIndex = 0;
  active = null;
  if (ws.classList.contains('fullMap')) focus(false);
  updateBanner();
  mobile('map');
  thought.show(next);
  canvas.show(rec, null, true);
  document.title = next.demo ? '观点地图 — 把争论摊开，立场你来定' : next.map.title + ' · 观点地图';
}
function home() {
  $('historyDlg').close();
  install(library.rows.find((r) => r.id === 'classroom') || demo());
}
function history() {
  const rows = $('recordRows');
  rows.replaceChildren();
  $('removeAll').hidden = !library.rows.length;
  $('historyDlg').querySelector('p.hint').textContent = library.remember
    ? '记录保存在此浏览器，最多 20 篇。删除时会同时移除对应的笔记。'
    : '本次新增记录仅保留在当前页。可在设置中开启浏览器保存。';
  if (!library.rows.length) {
    const empty = node('div', 'emptyState');
    empty.append(
      icon('BookOpen'),
      node('strong', '', '还没有阅读记录'),
      node('p', 'hint', '导入文章或写下第一次判断后，会在这里看到记录。'),
      button(
        'smallLink',
        '导入第一篇',
        () => {
          $('historyDlg').close();
          importer.open('link');
        },
        'Plus'
      )
    );
    rows.append(empty);
  }
  for (const r of library.rows) {
    const row = node('div', 'recordRow');
    const b = button('recordBtn', '', () => {
      install(r);
      $('historyDlg').close();
    });
    const date = new Intl.DateTimeFormat('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(r.time);
    b.append(
      node('strong', '', clip(r.map.title, 52)),
      node(
        'small',
        '',
        [
          date,
          r.doc.source,
          r.notes.step === 3 ? '思考完成' : r.notes.choice != null ? '思考中' : modeName(r.map),
        ].join(' · ')
      )
    );
    const remove = button(
      'iconBtn remove',
      '',
      () => {
        if (!confirm('删除《' + clip(r.map.title, 28) + '》和这篇文章的思考记录？')) return;
        library.delete(r.id);
        if (rec.id === r.id) install(demo());
        history();
      },
      'Trash2'
    );
    remove.setAttribute('aria-label', '删除' + r.map.title);
    row.append(b, remove);
    rows.append(row);
  }
  show('historyDlg');
}
function about() {
  const box = $('aboutText'),
    { doc: d, map: m } = rec;
  const list = [
    ...new Set([
      m.quick
        ? '这是旧版保存的记录，未调用 AI。可以重新分析。'
        : '由 ' + m.engine + ' 整理。' + (m.audited ? '模型对照原句做了第二次核对。' : '请仔细核对概括。'),
      (d.comments?.length ? '地图包含正文和你选中的评论。评论来自局部样本。' : '本次只分析了正文。') +
        '点击分支看主张，点击末端节点看依据。引文能定位不代表内容本身属实。',
      ...m.notes,
      ...d.warnings,
    ]),
  ];
  box.replaceChildren(node('h3', '', modeName(m)), ...list.map((s) => node('p', '', s)));
  show('aboutDlg');
}
const actions = {
  history,
  settings,
  source: () => source(),
  export: take,
  about,
  import: () => importer.open('link'),
  reanalyze: () => importer.again(rec.doc),
};
for (const b of all('[data-action]')) b.onclick = () => actions[b.dataset.action]();
for (const b of all('[data-panel]'))
  b.onclick = () => {
    if (active) dismiss();
    mobile(b.dataset.panel);
  };
$('home').onclick = $('demoAgain').onclick = home;
$('discussionLink').onclick = () => source(null, true);
$('phoneThink').onclick = () => {
  if (active) dismiss();
  mobile('think');
};
$('removeAll').onclick = () => {
  if (!confirm('清空全部阅读记录和对应的笔记？此操作无法撤销。')) return;
  library.delete();
  install(demo());
  history();
};
$('larger').onclick = () => canvas.scale(1.18);
$('smaller').onclick = () => canvas.scale(1 / 1.18);
$('zoomValue').onclick = () => canvas.scale(0);
$('focus').onclick = () => focus(!ws.classList.contains('fullMap'));
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') {
    if (ws.classList.contains('fullMap')) focus(false);
    else if (active) dismiss();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    importer.open('file');
  }
});
phone.addEventListener('change', () => {
  focus(false);
  canvas.layout();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) library.commit();
});
window.addEventListener('pagehide', () => library.commit());
install(demo());
localReady.then(() => {
  importer.refresh();
  updateBanner();
});
recordsReady.then(() => {
  if (rec.demo && !rec.time) {
    const stored = library.rows.find((r) => r.id === rec.id);
    if (stored) install(stored);
  }
});
