import { marked } from 'marked';
import { Readability } from '@mozilla/readability';
import { unzipSync, strFromU8 } from 'fflate';
import { clean, clip } from './material.js';
import { normalizeComments, splitComments, xConversation, commentsFromFragment } from './comments.js';
import { subSignal, aborted } from './models.js';
export const MAX_CHARS = 80000;
export const MAX_BYTES = 14 * 1024 * 1024;
const hostWechat = new Set(['mp.weixin.qq.com', 'mp.weixin.qq.com.cn']);
const hostX = new Set([
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  'mobile.x.com',
  'm.twitter.com',
]);
const BLOCKED =
  /环境异常|请完成安全验证|访问过于频繁|当前环境异常|该内容已被发布者删除|该内容已被删除|请在微信客户端打开|验证后继续访问|captcha|enable javascript|something went wrong. try reloading|access denied|error 403|attention required|^just a moment|^log in to x|^sign in to x|^Weixin Official Accounts Platform$/i;
function docError(s, kind = 'article') {
  const err = new Error(s);
  err.kind = kind;
  return err;
}
function splitLong(s) {
  const list = [];
  while (s.length > 1000) {
    const off = Math.max(...[...'。！？；.!?，, '].map((ch) => s.lastIndexOf(ch, 980)));
    let pos = off >= 450 ? off + 1 : 980;
    if (/[\ud800-\udbff]/.test(s[pos - 1])) pos--;
    list.push(s.slice(0, pos).trim());
    s = s.slice(pos).trim();
  }
  if (s) list.push(s);
  return list;
}
export function makeDocument(segments, meta = {}) {
  const a = typeof segments === 'string' ? segments.split(/\r\n?|\n/) : segments;
  if (!Array.isArray(a)) throw docError('没有可读的文章段落。');
  let title = clean(meta.title);
  const pars = a.map(clean).filter(Boolean);
  if (pars.length > 1 && meta.dropTitle && title === pars[0]) pars.shift();
  const paragraphs = pars.flatMap(splitLong);
  const chars = paragraphs.reduce((v, p) => v + p.length, 0);
  if (chars > MAX_CHARS || paragraphs.length > 4200)
    throw docError('正文约 ' + chars.toLocaleString() + ' 字，请分成不超过 8 万字、4200 段的章节。', 'large');
  const size = paragraphs.join('').replace(/[^\p{L}\p{N}]/gu, '').length;
  if (size < 12 && !(size >= 2 && meta.source === 'X 帖子'))
    throw docError('读到的文字太少，至少需要 12 个字。请把主张和理由一起贴进来。', 'short');
  if (!title) title = clip(paragraphs[0].split(/(?<=[。！？?!])\s*/u)[0], 42);
  if (meta.url && BLOCKED.test((title + '\n' + paragraphs[0]).slice(0, 190)))
    throw docError('链接只返回验证或登录提示，请粘贴能看到的文章正文。', 'blocked');
  return {
    title: clip(title, 140),
    paragraphs,
    source: clip(meta.source || '粘贴正文', 64),
    author: clip(meta.author || '', 76),
    url: meta.url || '',
    chars,
    comments: normalizeComments(meta.comments || [], '网页评论'),
    warnings: (meta.warnings || []).slice(0, 4).map((i) => clip(i, 200)),
  };
}
export function publicUrl(value) {
  let s = String(value || '')
    .trim()
    .replace(/&amp;/g, '&');
  if (!s || s.length > 4096 || /[\s\\\u0000-\u001f]/.test(s))
    throw docError('只粘贴一条完整的公开文章链接。', 'url');
  if (/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(s)) s = 'https://' + s;
  let u;
  try {
    u = new URL(s);
  } catch {
    throw docError('请填写有效的文章链接。', 'url');
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !['http:', 'https:'].includes(u.protocol) ||
    u.port ||
    u.username ||
    u.password ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) ||
    /\.(?:local|lan|home|internal|test|invalid|onion|localhost|arpa|localdomain|corp|intranet)$/i.test(host)
  )
    throw docError('这里只读取公开域名，不接受私网地址、带凭据或非标准端口的链接。', 'url');
  u.hostname = host;
  u.hash = '';
  if (hostWechat.has(host)) {
    if (!/^\/s(?:\/|$)/.test(u.pathname))
      throw docError('请复制公众号的文章链接，地址通常为 mp.weixin.qq.com/s/…', 'url');
    if (u.pathname.startsWith('/s/') && u.pathname.length > 10) u.search = '';
    else
      for (const k of [...u.searchParams.keys()])
        if (!['__biz', 'mid', 'idx', 'sn', 'chksm', 'appmsgid', 'itemidx'].includes(k))
          u.searchParams.delete(k);
    u.protocol = 'https:';
  } else if (hostX.has(host)) {
    u.protocol = 'https:';
    u.search = '';
    statusParts(u);
  } else {
    for (const k of [...u.searchParams.keys()]) {
      if (/^(?:utm_.*|fbclid|gclid|spm|share_source|ref_src|from)$/i.test(k)) u.searchParams.delete(k);
      if (/(?:token|auth|signature|secret|session|password|private|access.?key|api.?key)/i.test(k))
        throw docError('链接疑似含访问凭据。为保护隐私，请直接复制正文。', 'url');
    }
  }
  return u;
}
export function statusParts(u) {
  const m = u.pathname.match(
    /^\/(?:([a-zA-Z0-9_]{1,15})\/(?:status|statuses|article)|i\/web\/status|i\/status|i\/article)\/(\d{1,22})(?:\/(?:photo|video)\/\d+)?\/?$/i
  );
  if (!m) throw docError('请用某一条公开 X 帖子或长文的分享链接，不能从账号主页读取。', 'url');
  return { id: m[2], handle: m[1] || 'i', article: u.pathname.includes('/article/') };
}
export function sourceType(url) {
  try {
    const u = publicUrl(url);
    return hostX.has(u.hostname) ? 'x' : hostWechat.has(u.hostname) ? 'wx' : 'web';
  } catch {
    return 'web';
  }
}
function parseInert(html) {
  // Never attach untrusted markup to the app DOM. A template in an inert document does not load media.
  const doc = document.implementation.createHTMLDocument(''),
    fragment = doc.createElement('template');
  fragment.innerHTML = html;
  const f = fragment.content;
  const title = clean(
    f.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
      f.querySelector('h1, title')?.textContent
  );
  const author = clean(
    f.querySelector('#js_name,[rel=author],#js_author_name')?.textContent ||
      f.querySelector('meta[name=author]')?.getAttribute('content')
  );
  const comments = commentsFromFragment(f);
  for (const el of f.querySelectorAll(
    'script,style,noscript,iframe,frame,object,embed,template,svg,canvas,button,video,audio,picture,source,img,meta,base,link,form,nav,aside,footer,title,[aria-hidden=true],[hidden],#comments,.comments,.RichContent-actions'
  )) {
    el.remove();
  }
  for (const el of f.querySelectorAll('*')) {
    if (
      /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(el.getAttribute('style') || '') &&
      !['js_content', 'activity-name'].includes(el.id)
    ) {
      el.remove();
      continue;
    }
    for (const a of [...el.attributes])
      if (!['class', 'id', 'itemprop', 'data-testid'].includes(a.name)) el.removeAttribute(a.name);
  }
  doc.body.appendChild(f);
  doc.title = title;
  return { doc, title, author, comments };
}
export function plainBlocks(el) {
  const block =
    /^(ADDRESS|ARTICLE|BLOCKQUOTE|BR|DIV|DL|DT|DD|H[1-6]|HR|P|UL|OL|LI|PRE|SECTION|FIGURE|FIGCAPTION|TR|HEADER|TABLE|MAIN)$/;
  let all = '';
  const walk = (e, depth) => {
    if (depth > 150) return;
    if (e.nodeType === 3) {
      all += e.textContent.replace(/\s+/g, ' ');
      return;
    }
    if (e.nodeType !== 1) return;
    const isBlock = block.test(e.tagName);
    if (isBlock) all += '\n';
    for (const c of e.childNodes) walk(c, depth + 1);
    if (['TD', 'TH'].includes(e.tagName)) all += '  ';
    if (isBlock) all += '\n';
  };
  walk(el, 0);
  return all.split('\n').map(clean).filter(Boolean);
}
function htmlArticle(input, name = '') {
  const { doc, title, author, comments } = parseInert(input);
  const wx = doc.querySelector('#js_content'),
    post =
      doc.querySelector('[data-testid=twitterArticleRichTextView]') ||
      doc.querySelector('[data-testid=tweetText]');
  if (wx)
    return makeDocument(plainBlocks(wx), {
      title: clean(doc.querySelector('#activity-name')?.textContent) || title || name,
      author,
      source: '微信存档',
      comments,
      dropTitle: true,
    });
  if (post)
    return makeDocument(plainBlocks(post), {
      title: title || name,
      author,
      source: 'X 存档',
      comments,
      dropTitle: true,
    });
  let section = doc.querySelector(
    'article,[itemprop=articleBody],.article-content,.post-content,.entry-content,#content_views'
  );
  let t = title || name,
    a = author;
  if (!section) {
    try {
      const main = new Readability(doc.cloneNode(true), {
        charThreshold: 70,
        maxElemsToParse: 55000,
        serializer: (n) => n,
      }).parse();
      if (main?.content?.nodeType === 1) {
        section = main.content;
        t = main.title || t;
        a = a || main.byline;
      }
    } catch {}
  }
  return makeDocument(plainBlocks(section || doc.querySelector('main') || doc.body), {
    title: t,
    author: a,
    source: 'HTML',
    comments,
    dropTitle: true,
  });
}
function yamlParts(raw) {
  const m = raw.match(/^\uFEFF?---[\t ]*\r?\n([\s\S]{0,8000}?)\r?\n---[\t ]*\r?\n/);
  const prop = (k) => {
    const v =
      m?.[1]
        .split('\n')
        .find((s) => s.startsWith(k + ':'))
        ?.slice(k.length + 1)
        .trim() || '';
    return v.replace(/^["']|["']$/g, '').replace(/\\"/g, '"');
  };
  return { body: m ? raw.slice(m[0].length) : raw, title: prop('title'), author: prop('author') };
}
export function readText(
  raw,
  { mode = 'auto', title = '', source = '粘贴正文', url = '', author = '', warnings = [] } = {}
) {
  if (!raw.trim()) throw docError('请先粘贴文章正文。');
  if (raw.length > 1300000) throw docError('文件文字过长，请按章节导入。', 'large');
  if (mode === 'html') return htmlArticle(raw, title);
  const parts = splitComments(raw);
  raw = parts.body;
  const markdown =
    mode === 'md' ||
    (mode === 'auto' &&
      /(?:^|\n)(?:#{1,6}\s|> |[-*+] |\x60\x60\x60)|\[.+?\]\(https?:\/\/|\*\*.+?\*\*/m.test(raw));
  if (markdown) {
    const data = yamlParts(raw);
    const { doc, comments } = parseInert(
      marked.parse(data.body.replace(/^\uFEFF/, ''), { async: false, gfm: true, breaks: true })
    );
    doc.querySelectorAll('pre').forEach((el) => el.remove());
    const h = doc.body.querySelector('h1') || doc.body.querySelector('h2:first-child');
    const heading = h?.textContent?.trim() || '';
    return makeDocument(plainBlocks(doc.body), {
      title: data.title || heading || title,
      author: author || data.author,
      comments: [...parts.comments, ...comments],
      source,
      url,
      warnings,
      dropTitle: true,
    });
  }
  return makeDocument(raw, { title, author, source, url, warnings, comments: parts.comments });
}
async function readPdf(input, file, update) {
  const PDF = await import('./vendor/pdf.mjs');
  PDF.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.mjs', import.meta.url).href;
  const task = PDF.getDocument({
    data: input,
    isEvalSupported: false,
    useWorkerFetch: true,
    useSystemFonts: true,
    stopAtErrors: false,
    disableFontFace: true,
    cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
  });
  const pars = [];
  let size = 0,
    blank = 0;
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 160) throw docError('一次最多导入 160 页 PDF，请先按章节拆分。', 'large');
    for (let i = 1; i <= pdf.numPages; i++) {
      update?.('解析 PDF，第 ' + i + ' / ' + pdf.numPages + ' 页');
      const pg = await pdf.getPage(i),
        text = await pg.getTextContent(),
        lines = [];
      let cur = '',
        x = 0,
        y = 0;
      for (const item of text.items) {
        if (!('str' in item)) continue;
        const Y = item.transform[5],
          X = item.transform[4];
        if (cur && Math.abs(y - Y) > Math.max(2, item.height * 0.48)) {
          lines.push(cur.trim());
          cur = '';
        }
        if (cur && X - x > 2 && !/\s$/.test(cur)) cur += ' ';
        cur += item.str;
        x = X + item.width;
        y = Y;
        if (item.hasEOL) {
          if (cur.trim()) lines.push(cur.trim());
          cur = '';
        }
      }
      if (cur.trim()) lines.push(cur.trim());
      if (!lines.length) {
        blank++;
        continue;
      }
      let para = '';
      for (const l of lines) {
        if (!l) continue;
        if (/^\d{1,4}$/.test(l) && lines.length > 1 && (l === lines[0] || l === lines.at(-1))) continue;
        const gap = /[A-Za-z0-9]$/.test(para) && /^[A-Za-z0-9]/.test(l) ? ' ' : '';
        para += gap + l;
        if (/[。！？!?.”]$/.test(l) || para.length > 450) {
          pars.push(para);
          para = '';
        }
        size += l.length;
      }
      if (para) pars.push(para);
      pg.cleanup();
      if (size > MAX_CHARS + 2000) throw docError('PDF 正文超过 8 万字，请拆分后导入。', 'large');
    }
    if (!pars.length) throw docError('未找到文字层，这可能是扫描件。请先识别文字或粘贴正文。', 'scan');
    const { info } = await pdf.getMetadata().catch(() => ({}));
    return makeDocument(pars, {
      title: info?.Title || file,
      source: 'PDF',
      warnings: blank ? ['有 ' + blank + ' 页没有可读文字，地图仅依据成功读出的段落。'] : [],
    });
  } catch (e) {
    if (e.kind) throw e;
    if (e.name === 'PasswordException') throw docError('PDF 已加密，请提供可读取的版本。');
    throw docError('无法解析此 PDF。请确认文件完好，或粘贴正文。');
  } finally {
    await task.destroy().catch(() => {});
  }
}
function readDocx(buffer, name) {
  let xml,
    dup = false;
  try {
    const files = unzipSync(buffer, {
      filter: (f) => {
        if (f.name !== 'word/document.xml') return false;
        if (dup || !f.originalSize || f.originalSize > 9000000) throw docError('文档内容过大，请按章节拆分。');
        dup = true;
        return true;
      },
    });
    if (!files['word/document.xml']) throw docError('没有找到 Word 文档正文。');
    xml = strFromU8(files['word/document.xml']);
  } catch (e) {
    if (e.kind) throw e;
    throw docError('文件不是可读取的 DOCX，请另存为 DOCX 或粘贴正文。');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw docError('不支持含外部声明的 Word 文档。');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw docError('文档的 XML 已损坏。');
  const elems = (el, n) => [...el.getElementsByTagNameNS('*', n)];
  const paragraphs = [];
  let title = '';
  for (const p of elems(doc, 'p')) {
    const line = clean(
      elems(p, 't')
        .map((e) => e.textContent)
        .join('')
    );
    if (!line) continue;
    const style = elems(p, 'pStyle')[0]?.getAttribute('w:val');
    if (!paragraphs.length && !title && /^(Title|Heading1|标题1)$/.test(style || '')) title = line;
    else paragraphs.push(line);
  }
  return makeDocument(paragraphs, { title: title || name, source: 'Word' });
}
export async function readFile(file, update) {
  if (!file || !file.size) throw docError('请选择一个有内容的文件。');
  if (file.size > MAX_BYTES) throw docError('单文件最大 14 MB，请先选择一个章节。', 'large');
  const ext = file.name.split('.').at(-1).toLowerCase(),
    name = file.name.replace(/\.[^.]*$/, '');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === 'pdf') return readPdf(bytes, name, update);
  if (ext === 'docx') return readDocx(bytes, name);
  if (!['htm', 'html', 'txt', 'md', 'markdown', 'mdx', 'text'].includes(ext))
    throw docError('支持 Markdown、TXT、HTML、Word (.docx) 与含文字层的 PDF。');
  const raw = decode(bytes);
  if (raw.includes('\u0000')) throw docError('此文件不像文字文档，请检查文件格式。');
  if (ext === 'html' || ext === 'htm') return htmlArticle(raw, name);
  const md = ['markdown', 'md', 'mdx'].includes(ext);
  return readText(raw, { mode: md ? 'md' : 'txt', title: name, source: md ? 'Markdown' : 'TXT' });
}
function decode(bytes) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}
async function fetchPublic(url, signal, ms = 24000, opts = {}) {
  const ctrl = subSignal(signal, ms);
  try {
    const resp = await fetch(url, {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
      ...opts,
      signal: ctrl.signal,
    });
    if (!resp.ok) throw docError('源站未返回正文（HTTP ' + resp.status + '）。', 'blocked');
    if (Number(resp.headers.get('content-length')) > MAX_BYTES) throw docError('页面过大。', 'large');
    const reader = resp.body.getReader();
    let n = 0;
    const chunks = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_BYTES) {
        await reader.cancel();
        throw docError('内容过大。', 'large');
      }
      chunks.push(value);
    }
    const buf = new Uint8Array(n);
    let offset = 0;
    for (const x of chunks) {
      buf.set(x, offset);
      offset += x.length;
    }
    return { raw: buf, type: resp.headers.get('content-type') || '' };
  } catch (e) {
    if (signal?.aborted) throw aborted();
    throw e;
  } finally {
    ctrl.release();
  }
}
async function getJSON(url, signal, t) {
  return JSON.parse(decode((await fetchPublic(url, signal, t)).raw));
}
function enough(raw) {
  return (
    raw.length > 50 &&
    !BLOCKED.test(raw.slice(0, 400)) &&
    !/^(Error:|Not Found|Request blocked|Rate limit|Checking your browser)/i.test(raw.trim())
  );
}
export function readXStatus(data, u) {
  const { id, handle, article } = statusParts(u);
  const s = data?.status || data?.tweet;
  if (!s || String(s.id) !== id) throw docError('无法核对帖子编号。');
  const a = s.author || {},
    author = clean(a.name || a.screen_name || handle);
  const text = s.article?.content?.blocks;
  if (Array.isArray(text)) {
    const lines = text
      .filter((row) => !['atomic', 'code-block'].includes(row.type) && typeof row.text === 'string')
      .map((row) => row.text);
    if (lines.join('').length < 35) throw docError('未获取长文正文。');
    return makeDocument(lines, {
      title: s.article.title,
      source: 'X 长文',
      url: u.href,
      author,
      warnings: ['通过 FxEmbed 读取公开长文，不含图片和视频。'],
    });
  }
  if (
    article ||
    s.article ||
    !s.text ||
    (/https?:\/\/t\.co\/[a-zA-Z0-9]+$/.test(s.text.trim()) && s.text.trim().length < 40) ||
    /(?:x|twitter)\.com\/[^\s]+\/article\//i.test(s.text) ||
    (/…\s*$/.test(s.text) && s.text.length > 170)
  )
    throw docError('X 只返回摘要。', 'preview');
  return makeDocument(s.text, {
    source: 'X 帖子',
    url: u.href,
    author,
    warnings: ['通过 FxEmbed 读取公开帖子，不含图片和视频。'],
  });
}
export async function fetchXDiscussion(value, signal, cursor = '', previous = []) {
  const u = publicUrl(value);
  if (!hostX.has(u.hostname)) throw docError('需要 X 文章地址。');
  const { id } = statusParts(u);
  const path =
    'https://api.fxtwitter.com/2/conversation/' + id + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
  const data = await getJSON(path, signal, 15500);
  const discussion = xConversation(data, id, previous);
  if (!discussion) throw docError('没有取得匹配此帖的评论。');
  return { discussion, data };
}
async function getX(u, signal, publicReader) {
  const { id, handle, article } = statusParts(u);
  if (publicReader) {
    try {
      return readXStatus(await getJSON('https://api.fxtwitter.com/2/status/' + id, signal, 17200), u);
    } catch (e) {
      if (signal?.aborted) throw aborted();
      if (e.kind === 'preview')
        throw docError('X 返回的是摘要。请复制完整正文或使用带 /status/ 的分享链接。', 'preview');
    }
  }
  if (!article) {
    try {
      const entry = await getJSON(
        'https://publish.twitter.com/oembed?dnt=true&omit_script=true&url=' +
          encodeURIComponent('https://twitter.com/' + handle + '/status/' + id),
        signal,
        10000
      );
      const { doc } = parseInert(entry.html),
        p = doc.querySelector('blockquote p');
      if (!p) throw docError('缺少嵌入正文。');
      const lines = plainBlocks(p);
      if (
        lines
          .join('')
          .match(
            /(?:…|\.\.\.)\s*(?:https?:\/\/\S+)?\s*$|https:\/\/t.co\/\w+\s*$|(?:x|twitter)\.com\/\S*article\//
          )
      )
        throw docError('预览不完整。');
      return makeDocument(lines, {
        source: 'X 帖子',
        url: u.href,
        author: entry.author_name,
        warnings: ['从 X 嵌入接口获取。若只显示预览，请粘贴完整正文。'],
      });
    } catch (e) {
      if (signal?.aborted) throw aborted();
    }
  }
  throw docError('没有读到这条 X 的全文。请使用公开帖分享链接（含 /status/），或改用粘贴正文。', 'preview');
}
// The public WeChat reader sometimes includes its app menu before and after the actual post.
// Only cut a known sequence at the document edge; keep isolated words in the article.
export function cleanWechatRows(rows, title, author) {
  let ps = rows.slice();
  const i = ps.slice(0, 4).findIndex((p, j) => /^在小说阅读器读本章$/.test(p) && ps[j + 1] === '去阅读');
  if (i >= 0 && ps.slice(0, i).every((p) => p.length <= 100 && (p.includes(author) || p.length <= 24)))
    ps = ps.slice(i + 2);
  const end = ps.findIndex(
    (p, j) =>
      j >= ps.length - 9 &&
      p === '不喜欢' &&
      ps[j + 1] === '知道了' &&
      ps[j + 2] === '微信扫一扫' &&
      ps[j + 3] === '使用小程序'
  );
  if (end >= 0) ps = ps.slice(0, end);
  const plain = (v) => clean(v).replace(/[^\p{L}\p{N}]/gu, '');
  const head = plain(title);
  for (let n = 1; n <= Math.min(5, ps.length - 1); n++) {
    if (head.length >= 7 && plain(ps.slice(0, n).join('')) === head) {
      ps = ps.slice(n);
      break;
    }
  }
  return ps;
}
export function readerText(raw, u, service) {
  const wx = hostWechat.has(u.hostname);
  if (!enough(raw) || raw.trim().startsWith('<!DOCTYPE')) throw docError('解析服务没有读到正文。', 'blocked');
  const j = raw.match(/^Title:\s*([^\n]+)\n[\s\S]{0,3000}?Markdown Content:\s*\n/i);
  const p = yamlParts(raw);
  const title = clean(p.title || j?.[1] || ''),
    body = j ? raw.slice(j[0].length) : p.body;
  if (
    !enough(body) ||
    BLOCKED.test(title) ||
    (/(?:Weixin Official Accounts Platform|微信公众平台|Security Verification)$/i.test(title) &&
      body.length < 500)
  )
    throw docError('公众号未开放正文。', 'blocked');
  if (!title && raw.length < 150) throw docError('返回内容过短。', 'preview');
  let d = readText(body, {
    mode: 'md',
    title,
    author: p.author,
    source: wx ? '微信公众号' : u.hostname,
    url: u.href,
    warnings: ['通过 ' + service + ' 获取公开文字，动态加载的内容可能缺失。'],
  });
  if (title) d.title = clip(title, 140);
  if (wx)
    d = makeDocument(
      cleanWechatRows(d.paragraphs, d.title, d.author).filter((p) => /[\p{N}\p{L}]/u.test(p)),
      d
    );
  if (d.chars < 36 || BLOCKED.test(d.paragraphs.slice(0, 3).join(' ').slice(0, 350)))
    throw docError('只返回了验证提示。', 'blocked');
  return d;
}
export async function readLink(value, opts) {
  const u = publicUrl(value),
    { signal, local, reader = true, step = () => {} } = opts;
  // This endpoint includes the actual public reply tree. A status-only response has a count, not the replies.
  let thread = null;
  if (reader && hostX.has(u.hostname)) {
    step('读取 X 正文和公开回复');
    try {
      const { discussion, data } = await fetchXDiscussion(u.href, signal);
      thread = discussion;
      return { ...readXStatus(data, u), ...discussion };
    } catch (e) {
      if (signal?.aborted) throw aborted();
    }
  }
  if (local) {
    const ctrl = subSignal(signal, 46000);
    try {
      const resp = await fetch('./api/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Map-Client': 'map-v1' },
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        redirect: 'error',
        body: JSON.stringify({ url: u.href, fx: reader }),
        signal: ctrl.signal,
      });
      const data = await resp.json();
      if (resp.ok && data.paragraphs)
        return { ...makeDocument(data.paragraphs, { ...data, url: u.href }), ...thread };
      if (!reader || ['url', 'large', 'unsupported'].includes(data.kind))
        throw docError(data.error || '无法读取正文。', data.kind);
    } catch (e) {
      if (signal?.aborted) throw aborted();
      if (e.kind) throw e;
    } finally {
      ctrl.release();
    }
  }
  if (hostX.has(u.hostname)) return { ...(await getX(u, signal, reader)), ...thread };
  const wx = hostWechat.has(u.hostname);
  if (!wx && u.protocol === 'https:') {
    try {
      const { raw, type } = await fetchPublic(u.href, signal, 8600);
      if (type.includes('application/pdf')) return { ...(await readPdf(raw, '网页 PDF', step)), url: u.href };
      const s = decode(raw);
      if (!enough(s)) throw docError('缺少正文。');
      if (
        type.startsWith('text/plain') ||
        type.includes('markdown') ||
        /\.(?:md|markdown|txt)$/i.test(u.pathname)
      )
        return readText(s, { source: u.hostname, url: u.href });
      if (!type.includes('html')) throw docError('网页不支持。');
      const d = htmlArticle(s, '');
      if (d.chars < 60 || BLOCKED.test(d.title + ' ' + d.paragraphs[0])) throw docError('正文不完整');
      return { ...d, source: u.hostname, url: u.href };
    } catch (e) {
      if (signal?.aborted) throw aborted();
    }
  }
  if (reader && !/\.pdf$/i.test(u.pathname)) {
    const services = [['Defuddle', 'https://defuddle.md/' + u.href.replace(/^https?:\/\//, '')]];
    if (!wx) services.push(['Jina Reader', 'https://r.jina.ai/' + u.href]);
    for (const [name, link] of services) {
      step('正在通过 ' + name + ' 读取公开正文');
      try {
        const { raw } = await fetchPublic(link, signal, 24500, { headers: { Accept: 'text/plain' } });
        return readerText(decode(raw), u, name);
      } catch (e) {
        if (signal?.aborted) throw aborted();
      }
    }
  }
  if (wx && !reader)
    throw docError(
      '公众号通常不允许浏览器直接跨域读取。可启用公开链接解析、粘贴正文或导入保存的 HTML。',
      'blocked'
    );
  throw docError(
    '未取得有效正文，可能需要登录、验证或网站禁止跨域读取。请打开原文复制内容，或导入保存的 HTML / PDF。',
    'blocked'
  );
}
