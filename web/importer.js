import { node, $, all, show, report, newId, toast } from './ui.js';
import { readFile, readLink, readText, sourceType, publicUrl, MAX_CHARS } from './read.js';
import { analyze, checkQuotes, clip } from './analysis.js';
import { config, caps, aiReady } from './settings.js';
import { protocols, endpoint } from './models.js';
import { sample } from './samples.js';
import { initReview } from './review.js';
import { articleBody } from './material.js';
export function initImport(onRead, requireAI) {
  const dlg = $('importDlg'),
    review = initReview();
  let tab = 'link',
    stage = 'entry',
    job = null,
    doc = null,
    file = null,
    changedFrom = null;
  const error = (s = '', fix = false) => {
    report('importError', s);
    $('quickFix').hidden = !s || !fix;
  };
  const count = () => {
    const n = $('articleText').value.length;
    $('counter').textContent = n.toLocaleString() + ' 字';
    $('counter').classList.toggle('bad', n > MAX_CHARS);
  };
  function updateReader() {
    const via = $('useReader').checked,
      url = $('url').value.trim(),
      kind = sourceType(url);
    const first = caps.link ? '先用本机服务读取。' : '';
    const type =
      kind === 'x'
        ? '向 FxEmbed 提交帖子编号，读取原帖和公开回复。必要时使用 X 嵌入接口。'
        : kind === 'wx'
          ? '公众号链接可能发往 Defuddle。若未读到留言，可以在预览时补充。'
          : '公众号、网页链接可能发往 Defuddle 或 Jina Reader，X 帖子编号可能发往 FxEmbed 读取公开会话。';
    $('readerNote').textContent =
      first +
      (via ? type + '请勿提交私人链接。' : '已停用第三方解析。仅直接访问原站或 X 嵌入接口，受限时可粘贴正文。');
  }
  function refresh() {
    let engine = '连接 AI',
      where = '需先连接 AI 才能继续。文章和评论会保留在当前窗口。';
    if (config.engine === 'api') {
      engine = clip(config.model, 30);
      const host = new URL(endpoint(config.endpoint, config.protocol)).host;
      where =
        '生成时将正文和选中的评论发往 ' +
        host +
        '，使用 ' +
        protocols[config.protocol].name +
        '。通常调用两次，长文会分段计费。';
    } else if (config.engine === 'local') {
      engine = '本机 Qwen3 4B';
      where = '模型在这台 Mac 上运行，分析正文时无需联网。';
    }
    $('changeEngine').querySelector('span').textContent = engine;
    $('whereData').textContent = where;
    $('submitDoc').querySelector('span').textContent =
      stage === 'preview' ? '生成观点地图' : tab === 'file' && !file ? '选择文件' : '读取文章';
    $('composeInput').hidden = stage !== 'entry';
    $('previewInput').hidden = stage !== 'preview';
    $('analysisProgress').hidden = $('stop').hidden = stage !== 'busy';
    $('changeEngine').hidden = $('submitDoc').hidden = $('whereData').hidden = stage === 'busy';
    if (!aiReady()) $('submitDoc').querySelector('span').textContent = '先连接 AI';
    $('inputTitle').textContent = stage === 'preview' ? '确认文章' : stage === 'busy' ? '正在阅读' : '导入文章';
    updateReader();
    count();
  }
  function setTab(t, focus = true) {
    if (job) return;
    tab = t;
    stage = 'entry';
    doc = null;
    review.clear();
    if (tab !== 'text') changedFrom = null;
    for (const el of all('.tabs button')) el.setAttribute('aria-pressed', String(tab === el.dataset.tab));
    for (const name of ['link', 'text', 'file']) $('tab-' + name).hidden = name !== t;
    error();
    refresh();
    if (focus) $(t === 'link' ? 'url' : t === 'text' ? 'articleText' : 'dropArea').focus();
  }
  function open(t, keep = false) {
    if (job) return;
    if (!keep) {
      file = null;
      changedFrom = null;
      $('upload').value = '';
    }
    setTab(t || tab, false);
    show('importDlg');
    setTab(t || tab);
  }
  function preview(article) {
    doc = article;
    stage = 'preview';
    error();
    refresh();
    const { title, source, author, chars, warnings } = doc;
    const paragraphs = articleBody(doc);
    review.init(doc);
    $('readMeta').textContent = [source, chars.toLocaleString() + ' 字', paragraphs.length + ' 段'].join(' · ');
    $('readHeading').textContent = title;
    const area = $('readPreview');
    area.replaceChildren();
    for (const p of paragraphs) area.append(node('p', '', p));
    area.scrollTop = 0;
    $('readInfo').textContent = [author ? '作者：' + author : '', ...warnings].filter(Boolean).join('　');
    $('readInfo').hidden = !$('readInfo').textContent;
    dlg.scrollTop = 0;
    $('submitDoc').focus({ preventScroll: true });
  }
  function reset() {
    review.clear();
    $('articleName').value = '';
    $('articleText').value = '';
    $('url').value = '';
    $('upload').value = '';
    $('readPreview').replaceChildren();
    $('readInfo').textContent = $('readHeading').textContent = $('readMeta').textContent = '';
    file = null;
    changedFrom = null;
    doc = null;
    tab = 'link';
  }
  function stop() {
    const current = job;
    job = null;
    current?.abort();
    stage = doc ? 'preview' : 'entry';
    refresh();
  }
  const progress = (msg, pc) => {
    $('phase').textContent = msg;
    if (pc != null) $('progress').value = pc;
    else $('progress').removeAttribute('value');
  };
  async function go(f) {
    if (job) return;
    if (!aiReady()) {
      requireAI(() => {
        if (dlg.open) refresh();
      });
      return;
    }
    error();
    const making = stage === 'preview';
    if (!making) {
      if (tab === 'file' && !file && !f) {
        $('upload').click();
        return;
      }
      if (tab === 'link') {
        try {
          publicUrl($('url').value);
        } catch (e) {
          error(e.message, true);
          return;
        }
      }
      if (tab === 'text' && !$('articleText').value.trim()) {
        error('请先粘贴要阅读的文字。');
        return;
      }
    }
    let packed;
    if (making) {
      try {
        packed = review.pack(doc);
        if (!packed) return;
      } catch (e) {
        error(e.message);
        return;
      }
    }
    const current = new AbortController();
    job = current;
    stage = 'busy';
    refresh();
    const opts = {
      signal: current.signal,
      local: caps.link,
      reader: $('useReader').checked,
      step: (msg, pc) => {
        if (current === job) progress(msg, pc);
      },
    };
    $('phaseText').textContent = making
      ? config.engine === 'local'
        ? '本机正在阅读。第一次加载模型会稍慢一些。'
        : '阅读内容已发给所选模型，停止后已发出的请求仍可能计费。'
      : '先提取正文，确认后才会开始分析。';
    progress(making ? '开始整理观点' : '正在读取文章', making ? 4 : null);
    try {
      if (making) {
        const map = await analyze(packed, { ...config }, current.signal, opts.step);
        if (job !== current) return;
        if (!checkQuotes(packed, map)) throw Error('引文没有通过原文核对，请更换文章或分析方式。');
        const record = { id: newId(), time: Date.now(), doc: packed, map, notes: { step: 0 }, demo: false };
        job = null;
        dlg.close();
        reset();
        onRead(record);
      } else {
        const next =
          tab === 'link'
            ? await readLink($('url').value, opts)
            : tab === 'file'
              ? await readFile(file || f, opts.step)
              : readText($('articleText').value, {
                  title: $('articleName').value.trim(),
                  mode: changedFrom ? 'txt' : 'auto',
                  source: changedFrom ? '编辑后的正文' : '粘贴正文',
                  warnings: changedFrom ? ['已手动编辑。本次引文对应你确认的正文。'] : [],
                });
        if (job !== current) return;
        if (tab === 'text' && changedFrom) next.comments = [...changedFrom, ...next.comments];
        if (tab === 'text' && $('articleName').value.trim()) next.title = clip($('articleName').value, 140);
        job = null;
        preview(next);
      }
    } catch (e) {
      if (job !== current) return;
      job = null;
      stage = making ? 'preview' : 'entry';
      refresh();
      error(e.message || '没有读到内容，请换一种导入方式。', !making && tab === 'link');
    }
  }
  function upload(f) {
    if (!f || job) return;
    if (!aiReady()) {
      requireAI(() => upload(f));
      return;
    }
    if (!dlg.open) open('file');
    else setTab('file', false);
    file = f;
    go(f);
  }
  $('readingForm').onsubmit = (e) => {
    e.preventDefault();
    go();
  };
  $('stop').onclick = stop;
  dlg.addEventListener('close', () => {
    if (job) stop();
    if (!dlg.open) reset();
  });
  for (const b of all('[data-tab]')) b.onclick = () => setTab(b.dataset.tab);
  $('articleText').oninput = count;
  $('url').oninput = updateReader;
  $('useReader').onchange = updateReader;
  $('dropArea').onclick = () => $('upload').click();
  $('upload').onchange = () => {
    const f = $('upload').files[0];
    $('upload').value = '';
    upload(f);
  };
  $('backInput').onclick = () => {
    file = null;
    setTab(tab);
  };
  $('editBody').onclick = () => {
    if (!doc) return;
    $('articleName').value = doc.title;
    $('articleText').value = articleBody(doc).join('\n\n');
    changedFrom = review.selected();
    setTab('text');
  };
  for (const b of all('[data-sample]')) b.onclick = () => preview(sample());
  const canPaste = (e) =>
    !e.target.closest('textarea,input,[contenteditable]') && !document.querySelector('dialog[open]');
  document.addEventListener('paste', (e) => {
    if (job || !canPaste(e)) return;
    if (e.clipboardData?.files?.[0]) {
      e.preventDefault();
      upload(e.clipboardData.files[0]);
      return;
    }
    const data = e.clipboardData?.getData('text/plain')?.trim();
    if (!data) return;
    if (/^(?:https?:\/\/|mp\.weixin\.qq\.com\/|(?:www\.)?(?:twitter|x)\.com\/)\S+$/i.test(data)) {
      e.preventDefault();
      requireAI(() => {
        open('link');
        $('url').value = data;
        updateReader();
      });
    } else if (data.length >= 12) {
      e.preventDefault();
      requireAI(() => {
        open('text');
        $('articleText').value = data;
        count();
      });
    }
  });
  let drag = 0;
  const isFile = (e) => e.dataTransfer?.types.includes('Files');
  const allow = () => !job && !document.querySelector('dialog[open]:not(#importDlg)');
  document.addEventListener('dragenter', (e) => {
    if (!isFile(e)) return;
    e.preventDefault();
    drag++;
    if (allow()) {
      if (dlg.open) dlg.classList.add('drag');
      else $('dragHint').hidden = false;
    }
  });
  document.addEventListener('dragover', (e) => {
    if (isFile(e)) e.preventDefault();
  });
  const end = () => {
    drag = 0;
    $('dragHint').hidden = true;
    dlg.classList.remove('drag');
  };
  document.addEventListener('dragleave', (e) => {
    if (isFile(e) && --drag <= 0) end();
  });
  document.addEventListener('drop', (e) => {
    if (!isFile(e)) return;
    e.preventDefault();
    end();
    if (!allow()) return;
    const fs = e.dataTransfer.files;
    if (fs.length > 1) {
      if (dlg.open) error('一次只导入一篇文章。');
      else toast('一次只导入一篇文章。');
      return;
    }
    if (dlg.open && stage === 'preview') {
      if (!aiReady()) {
        requireAI(() => {
          if (dlg.open) {
            $('previewDiscussion').click();
            review.addFile(fs[0]);
          }
        });
        return;
      }
      $('previewDiscussion').click();
      review.addFile(fs[0]);
      return;
    }
    upload(fs[0]);
  });
  refresh();
  return {
    open: (t) => requireAI(() => open(t)),
    refresh,
    again: (d) =>
      requireAI(() => {
        open();
        preview(d);
      }),
  };
}
