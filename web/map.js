import { clip } from './analysis.js';
export const palette = [
  ['#1255dd', '#c7e0ff', '#edf5ff'],
  ['#ef521b', '#ffdcc2', '#fff3e9'],
  ['#259444', '#d6f2c5', '#f1faec'],
  ['#7b57c8', '#e5d8ff', '#f7f2ff'],
  ['#a57005', '#fee69b', '#fff9df'],
];
const F = '"PingFang SC","Microsoft YaHei","Hiragino Sans GB","Noto Sans CJK SC",Arial,sans-serif';
const SERIF = '"Songti SC","Noto Serif CJK SC","STSong","SimSun",serif';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[s]
  );
let measure, segmenter;
function widthOf(text, size, weight = '650', family = F) {
  measure ||= document.createElement('canvas').getContext('2d');
  measure.font = weight + ' ' + size + 'px ' + family;
  return measure.measureText(text).width;
}
function fitLines(text, width, base, maxLines, minimum = 18, wt = '650') {
  let lines = [],
    size = base;
  const tokens = String(text).match(/[A-Za-z0-9./+_%-]+|./gu) || [''];
  while (size >= minimum) {
    let buf = '';
    lines = [];
    for (const word of tokens) {
      if (widthOf(buf + word, size, wt) > width && buf && !/^[！。，？：；、）”！？,.!?]/u.test(word)) {
        lines.push(buf.trim());
        buf = '';
      }
      if (widthOf(word, size, wt) > width) {
        for (const ch of word) {
          if (widthOf(buf + ch, size, wt) > width) {
            lines.push(buf);
            buf = '';
          }
          buf += ch;
        }
      } else buf += word;
    }
    if (buf.trim()) lines.push(buf.trim());
    if (size === minimum) break;
    if (lines.length <= maxLines) {
      const orphan = lines.length > 1 && widthOf(lines.at(-1), size, wt) < width * 0.28;
      const tooTight = lines.some((l) => widthOf(l, size, wt) > width + 1);
      if ((!orphan || size <= base * 0.8) && !tooTight) break;
    }
    size = Math.max(minimum, size - 1);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let a = lines.at(-1);
    while (a && widthOf(a + '…', size, wt) > width) a = [...a].slice(0, -1).join('');
    lines[lines.length - 1] = a + '…';
  }
  // Find a balanced CJK word boundary, including for a short last line.
  if (lines.length > 1 && typeof Intl.Segmenter === 'function') {
    segmenter ||= new Intl.Segmenter('zh-Hans', { granularity: 'word' });
    for (let i = lines.length - 2; i >= 0; i--) {
      const a = lines[i],
        b = lines[i + 1],
        s = a + (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b) ? ' ' : '') + b;
      let best = Infinity;
      for (const { index: k } of segmenter.segment(s)) {
        const x = s.slice(0, k).trimEnd(),
          y = s.slice(k).trimStart();
        if (!x || !y || /^[.。,，；？：…！)）\]】」』”、!?：:]/.test(y) || /[（(【「『“]$/.test(x)) continue;
        const u = widthOf(x, size, wt),
          v = widthOf(y, size, wt);
        if (u > width || v > width) continue;
        const score =
          Math.abs(u - v) +
          Math.max(0, v - u) * 0.12 +
          (/组$|者$|方$|[,，、]$/.test(x) ? -size * 0.7 : 0) +
          (/^(?:不该|应当|是否|AI\s)/.test(y) ? -size * 0.4 : 0);
        if (score < best) {
          best = score;
          lines[i] = x;
          lines[i + 1] = y;
        }
      }
    }
  }
  return { lines, size, step: size * 1.3 };
}
function label(layout, x, mid, anchor = 'middle', weight = 700, color = '#1a1b1d') {
  return (
    '<text text-anchor="' +
    anchor +
    '" font-weight="' +
    weight +
    '" fill="' +
    color +
    '" font-size="' +
    layout.size +
    '">' +
    layout.lines
      .map(
        (v, i) =>
          '<tspan x="' +
          x +
          '" y="' +
          (mid + (i - (layout.lines.length - 1) / 2) * layout.step + layout.size * 0.36) +
          '">' +
          esc(v) +
          '</tspan>'
      )
      .join('') +
    '</text>'
  );
}
const pen = (x, y, color) =>
  `<g transform="translate(${x} ${y})" stroke="${color}" stroke-width="5.3" fill="none" stroke-linecap="round"><path d="M-14 0l-6-9M0-4l1-11M14-1l6-9"/></g>`;
function iconMap(isDemo) {
  const face = isDemo
    ? `<path d="M50 69 47 47Q45 24 77 21L124 18Q150 17 152 42L153 64" fill="#fffdf4" stroke-width="4.1"/>
 <path d="M44 45q-14 1-8 18 2 4 11 2M153 36q15-3 12 16l-11 4" fill="#1652df"/>
 <path d="M93 20 92 9M92 11C81 11 83-3 91-3C100-4 101 11 92 11" fill="#b9defe"/>
 <path d="M67 56Q53 30 86 30L124 27Q141 28 138 44Q137 56 119 57L82 60Q71 60 67 56Z" fill="#1757ef"/>
 <path d="M86 41v8M118 38v7" stroke="#fff" stroke-width="7"/>
 <path d="M16 37 4 33M22 26 12 15M34 18 30 5" stroke="#1254de" stroke-width="4.8"/>`
    : `<path d="M45 58 39 17 77 28 104 4 142 15 146 57" fill="#fffded"/>
 <path d="M77 28 79 59M104 4 110 55M45 37q11-6 19 7t24-3l11-8" stroke="#1355e2" stroke-dasharray="5 6"/>
 <path d="M118 25Q109 9 122 4Q135-1 139 11Q143 22 126 37Z" fill="#ff5b22"/><circle cx="126" cy="14" r="4" fill="white" stroke="none"/>
 <path d="M19 39 4 36M23 28 12 19M32 19 28 6" stroke="#1254de" stroke-width="4.8"/>`;
  return `<g stroke="#171615" stroke-width="3.8" stroke-linejoin="round" stroke-linecap="round" fill="none">${face}
 <path d="M4 111 19 63Q66 49 99 72Q154 47 192 58L206 105Q142 97 101 125Q66 101 4 111Z" fill="#fffef7"/>
 <path d="M98 71 101 124M15 107q36-18 80 7m10-1q42-24 91-14M32 74q29-8 54 5M25 87q33-10 60 3M119 78q16-11 41-12M120 89q18-10 50-10" stroke-width="3"/>
 <path d="M155 83 179 19l12 5-24 65-14 9Z" fill="#ffd230"/>
 <path d="M179 18 182 11Q188 8 194 15L191 24M155 83l13 6-15 9 2-15Z" fill="#fff3d2"/>
 <path d="m154 91 5 3-6 4z" fill="#151515"/><path d="m173 34 13 5" stroke-width="2.5"/>
 </g>`;
}
function cardOutline(w, h) {
  return `M20 1 Q${w * 0.47} -2 ${w - 24} 1 Q${w} 1 ${w} 24 L${w} ${h - 24} Q${w} ${h} ${w - 23} ${h} Q${w * 0.53} ${h - 1} 23 ${h} Q1 ${h + 1} 1 ${h - 22} L0 22 Q0 3 20 1Z`;
}
const openQuote = (x, y) =>
  `<path transform="translate(${x} ${y})" d="M0 1a4.2 4.2 0 1 1 8.4 0q0 8-7.4 11l-1-2c3-2 4-3 4-5a4 4 0 0 1-4-4M11 1a4.2 4.2 0 1 1 8.4 0q0 8-7.5 11l-1-2q4-3 4-5a4 4 0 0 1-3.9-4" fill="#aeb1b4"/>`;
function makeMap(model, demo, active = null, compact = false) {
  const width = 1110,
    rootW = 274,
    rootX = 17,
    rootRight = rootX + rootW,
    midX = 397,
    midW = 219,
    reasonX = 683,
    reasonW = 411;
  const many = model.sides.length >= 4 || model.sides.reduce((n, s) => n + s.points.length, 0) > 7;
  const title = fitLines(model.question, rootW - 32, demo ? 36 : 31, 4, 21, '800');
  const rootH = 169 + title.step * title.lines.length;
  const gap = many ? 11 : 16,
    groupGap = many ? 35 : demo ? 58 : 47;
  const arr = model.sides.map((s, i) => {
    const lab = fitLines(
      s.label,
      midW - 22,
      demo ? 36 : s.label.length > 24 ? 23 : 29,
      model.sides.length === 1 ? 5 : 3,
      19,
      '780'
    );
    const points = s.points.map((p, j) => {
      const l = fitLines(p.text, reasonW - 82, demo ? 25 : p.text.length > 26 ? 21 : 23, 3, 18, '620');
      return { p, l, h: Math.max(many ? 54 : 60, l.lines.length * l.step + 21) };
    });
    const midH = Math.max(73, 28 + lab.lines.length * lab.step);
    return {
      s,
      lab,
      midH,
      points,
      h: Math.max(midH + 3, points.reduce((n, p) => n + p.h, 0) + gap * (points.length - 1)),
    };
  });
  const bodyH = arr.reduce((x, c) => x + c.h, 0) + groupGap * (arr.length - 1),
    height = Math.max(rootH + 50, bodyH + 56, arr.length < 3 ? 380 : 488);
  const cy = height / 2;
  const button = (str, caption, action, aria) =>
    compact
      ? '<g>' + str + '</g>'
      : `<g role="button" tabindex="0" class="mapNode" data-hit="${action}" aria-label="${esc(aria || caption)}"><title>${esc(caption)}</title>${str}</g>`;
  let wires = '',
    labels = '',
    y = (height - bodyH) / 2 + 4;
  for (const [i, node] of arr.entries()) {
    const { s, h, points, midH, lab } = node,
      center = Math.round(y + h / 2),
      [ink, fill] = palette[i % palette.length];
    const picked = active?.i === i;
    const begin = cy + ((i - (arr.length - 1) / 2) / Math.max(1, arr.length - 1)) * Math.min(150, rootH * 0.58);
    const tip = midX - 11;
    wires += `<path d="M${rootRight - 8} ${begin} C ${rootRight + 51} ${begin} ${midX - 65} ${center} ${tip} ${center}" fill="none" stroke="${ink}" stroke-width="${picked ? 6 : 4.5}" stroke-linecap="round"/><path d="M${tip - 12} ${center - 9}L${tip + 1} ${center} ${tip - 12} ${center + 9}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
    let main = `<rect class="outline" x="${midX}" y="${center - midH / 2}" width="${midW}" height="${midH}" rx="17" fill="${fill}" stroke="${picked ? ink : 'transparent'}" stroke-width="2.8"/>${pen(midX + midW * 0.48, center - midH / 2 - 9, ink)}${label(lab, midX + midW / 2, center, 'middle', 780)}`;
    labels += button(main, s.label + ' · ' + s.claim, 'side:' + i, '查看' + s.label + '的主张与原文');
    let py = y + (h - points.reduce((a, b) => a + b.h, 0) - gap * (points.length - 1)) / 2;
    for (const [j, b] of points.entries()) {
      const ty = py + b.h / 2;
      const highlighted = picked && active?.j === j;
      wires += `<path d="M${midX + midW - 1} ${center} C ${midX + midW + 36} ${center} ${reasonX - 42} ${ty} ${reasonX + 1} ${ty}" stroke="${ink}" fill="none" stroke-width="${highlighted ? 4.2 : 3}" stroke-linecap="round"/>`;
      const origin = b.p.comment ? '评论 ' + b.p.comment : '第 ' + (b.p.p + 1) + ' 段';
      const indicator = b.p.comment
        ? `<g transform="translate(${reasonX + reasonW - 37} ${ty - 10})" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"><path d="M20 8a9 9 0 0 1-12 10L2 20l2-5A9 9 0 1 1 20 8Z"/><path d="M7 8h9M7 12h6"/></g>`
        : openQuote(reasonX + reasonW - 34, ty - 4);
      let rect = `<rect class="outline" x="${reasonX}" y="${py}" width="${reasonW}" height="${b.h}" rx="14" fill="${highlighted ? palette[i % 5][2] : '#ffffff'}" stroke="${highlighted ? ink : '#7f8182'}" stroke-width="${highlighted ? 2.5 : 1.25}"/><circle cx="${reasonX + 24}" cy="${ty}" r="7.9" fill="${ink}"/>${label(b.l, reasonX + 46, ty, 'start', 620)}${indicator}`;
      labels += button(
        rect,
        b.p.text + ' · ' + origin,
        'point:' + i + ':' + j,
        '查看出处，' + origin + '，' + b.p.text
      );
      py += b.h + gap;
    }
    y += h + groupGap;
  }
  let p = cardOutline(rootW, rootH);
  let question = `<g transform="translate(${rootX} ${cy - rootH / 2}) rotate(-2 ${rootW / 2} ${rootH / 2})"><path d="${p}" fill="#201f20" transform="translate(6 9)"/><path class="outline" d="${p}" stroke="#1f1d1a" stroke-width="3.6" stroke-linejoin="round" fill="#fffef9"/><g transform="translate(36 18) scale(.94)">${iconMap(demo)}</g>${label(title, rootW / 2, 144 + (title.step * title.lines.length) / 2, 'middle', 800)}<path d="M36 ${rootH - 16}Q116 ${rootH - 24} 235 ${rootH - 17}" stroke="#ffc600" stroke-width="6" fill="none" stroke-linecap="round"/></g>`;
  labels = button(question, model.question, 'root', '核心问题，' + model.question + '，查看全文') + labels;
  return { width, height, content: `<g font-family="${esc(F)}">${wires}${labels}</g>` };
}
function element(t, k, v) {
  const n = document.createElement(t);
  if (k) n.className = k;
  if (v) n.textContent = v;
  return n;
}
function smallMap(tree, m, active) {
  tree.replaceChildren();
  const root = element('button', 'mroot');
  root.dataset.hit = 'root';
  root.innerHTML = '<svg viewBox="-3 -8 220 145" aria-hidden="true">' + iconMap(m.demo) + '</svg>';
  root.append(element('span', '', m.map.question));
  tree.append(root);
  for (const [i, s] of m.map.sides.entries()) {
    let section = element('div', 'mbranch');
    section.style.setProperty('--branch', palette[i % 5][0]);
    section.style.setProperty('--lite', palette[i % 5][1]);
    const choice = element('button', 'mside', s.label);
    choice.dataset.hit = 'side:' + i;
    section.append(choice);
    for (const [j, p] of s.points.entries()) {
      const line = element('button', 'mpoint' + (active?.i === i && active?.j === j ? ' on' : ''));
      line.append(
        element('span', '', p.text),
        element('small', '', p.comment ? '评论 ' + p.comment : '§' + (p.p + 1))
      );
      line.dataset.hit = 'point:' + i + ':' + j;
      section.append(line);
    }
    tree.append(section);
  }
}
export class CanvasMap {
  constructor(box, tree, handler, showZoom) {
    this.box = box;
    this.tree = tree;
    this.handler = handler;
    this.showZoom = showZoom;
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    for (const el of [box, tree])
      el.addEventListener('click', (e) => {
        if (this.ignore) return;
        const which = e.target.closest('[data-hit]')?.dataset.hit;
        if (which) this.activate(which);
      });
    box.addEventListener('keydown', (e) => {
      const hit = e.target.closest('[data-hit]')?.dataset.hit;
      if (hit && ['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        this.activate(hit);
        return;
      }
      const controls = { '+': 1.18, '=': 1.18, '-': 1 / 1.18, 0: 0 };
      if (Object.hasOwn(controls, e.key)) {
        e.preventDefault();
        this.scale(controls[e.key]);
      }
    });
    const moving = new Map();
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.ignore = false;
      this.panning = false;
      this.oldDistance = 0;
      moving.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    box.addEventListener('pointermove', (e) => {
      let first = moving.get(e.pointerId);
      if (!first) return;
      const dx = e.clientX - first.x,
        dy = e.clientY - first.y;
      if (!this.panning && Math.hypot(dx, dy) < 4) return;
      if (!this.panning) {
        this.ignore = true;
        this.panning = true;
        box.classList.add('panning');
        try {
          box.setPointerCapture(e.pointerId);
        } catch {}
      }
      moving.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (moving.size >= 2) {
        const [a, b] = [...moving.values()],
          d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.oldDistance > 0 && d > 0) this.scale(d / this.oldDistance);
        this.oldDistance = d;
      } else {
        this.x += dx;
        this.y += dy;
        this.layout();
      }
    });
    const up = (e) => {
      moving.delete(e.pointerId);
      this.oldDistance = 0;
      if (!moving.size) {
        box.classList.remove('panning');
        this.panning = false;
        setTimeout(() => {
          this.ignore = false;
        }, 100);
      }
    };
    for (const a of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'])
      box.addEventListener(a, up);
    box.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey && this.zoom <= 1) return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) this.scale(Math.exp(-e.deltaY * 0.008));
        else {
          this.x -= e.deltaX;
          this.y -= e.deltaY;
          this.layout();
        }
      },
      { passive: false }
    );
    new ResizeObserver(() => this.layout()).observe(box);
  }
  activate(which) {
    const [kind, i, j] = which.split(':');
    this.handler(kind, Number(i), Number(j));
  }
  show(record, active = null, reset = false) {
    this.record = record;
    const { width, height, content } = makeMap(record.map, record.demo, active);
    this.wh = [width, height];
    this.box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="graph" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="group" aria-label="核心问题与各方理由">${content}</svg>`;
    this.svg = this.box.firstElementChild;
    smallMap(this.tree, record, active);
    if (reset) this.scale(0);
    else this.layout();
  }
  scale(ratio) {
    const next = ratio ? Math.max(0.55, Math.min(3.2, this.zoom * ratio)) : 1;
    if (ratio) {
      this.x *= next / this.zoom;
      this.y *= next / this.zoom;
    } else this.x = this.y = 0;
    this.zoom = next;
    this.layout();
  }
  layout() {
    if (!this.svg) return;
    const width = this.box.clientWidth,
      height = this.box.clientHeight;
    if (!width || !height) return;
    const [w, h] = this.wh;
    const k = Math.min((width - 12) / w, (height - 12) / h, 1.6) * this.zoom;
    const a = Math.max(0, (w * k - width) / 2 + width * 0.23),
      b = Math.max(0, (h * k - height) / 2 + height * 0.2);
    this.x = Math.max(-a, Math.min(a, this.x));
    this.y = Math.max(-b, Math.min(b, this.y));
    this.svg.style.transform =
      'translate(' +
      ((width - w * k) / 2 + this.x) +
      'px,' +
      ((height - h * k) / 2 + this.y) +
      'px) scale(' +
      k +
      ')';
    this.showZoom(this.zoom);
  }
}
export async function makePng(entry) {
  const map = makeMap(entry.map, entry.demo, null, true);
  const w = map.width + 112;
  const head = fitLines(entry.map.title, w - 136, 35, 3, 25, '800');
  const top = 118 + head.lines.length * head.step,
    h = top + map.height + 103;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><pattern id="dots" x="0" y="0" patternUnits="userSpaceOnUse" width="21" height="21"><circle r="1" cx="2" cy="2" fill="#e4e0d4"/></pattern></defs>
 <rect width="100%" height="100%" fill="#fffcf6"/><rect width="100%" height="100%" fill="url(#dots)"/><g font-family="${esc(F)}"><text x="60" y="58" font-weight="800" font-size="26" fill="#164fd0">观点地图</text>
 <text text-anchor="end" x="${w - 60}" y="58" font-size="19" fill="#444">${esc(entry.demo ? '示例文章' : clip(entry.doc.source, 24))}　/　${esc(modeName(entry.map))}</text>
 <g font-family="${esc(SERIF)}">${label(head, 60, 91 + (head.lines.length * head.step) / 2, 'start', 800)}</g>
 <g transform="translate(56,${top})">${map.content}</g>
 <path d="M60 ${h - 71}h${w - 120}" stroke="#d3cfc7" stroke-width="1"/>
 <text x="60" y="${h - 32}" font-size="18" fill="#565552">${entry.doc.comments?.length ? '正文与 ' + entry.doc.comments.length + ' 条评论 · 对话气泡标示评论引用' : '仅整理文中观点，判断留给你。'}</text><text text-anchor="end" x="${w - 60}" y="${h - 32}" font-size="16" fill="#565552">kayshen-x.github.io/opinion-map</text></g></svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = w * 2;
    c.height = Math.ceil(h * 2);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!blob) throw Error('图片保存失败。');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function modeName(map) {
  return map.mode === 'info' ? '信息要点' : map.mode === 'single' ? '单方主张' : '观点对照';
}
