import {
  BookOpen,
  BookOpenText,
  MessageCircle,
  Settings,
  Settings2,
  Plus,
  PencilLine,
  Pencil,
  Map as MapIcon,
  ArrowUpRight,
  Upload,
  RefreshCw,
  Minus,
  Maximize,
  Minimize,
  MousePointer2,
  ArrowRight,
  X,
  Link2,
  AlignLeft,
  FileUp,
  FolderOpen,
  ArrowLeft,
  Eye,
  EyeOff,
  Bolt,
  ExternalLink,
  FileImage,
  Download,
  FileDown,
  Copy,
  Trash2,
  Quote,
  Check,
  ChevronRight,
  Undo2,
  Search,
  ChevronUp,
  ChevronDown,
  ShieldCheck,
  ArrowDown,
  LockKeyhole,
  CircleCheck,
  FileText,
  CornerDownRight,
  Highlighter,
  Info,
  NotebookPen,
} from 'lucide';
const icons = {
  BookOpen,
  BookOpenText,
  MessageCircle,
  Settings,
  Settings2,
  Plus,
  PencilLine,
  Pencil,
  Map: MapIcon,
  ArrowUpRight,
  Upload,
  RefreshCw,
  Minus,
  Maximize,
  Minimize,
  MousePointer2,
  ArrowRight,
  X,
  Link2,
  AlignLeft,
  FileUp,
  FolderOpen,
  ArrowLeft,
  Eye,
  EyeOff,
  Bolt,
  ExternalLink,
  FileImage,
  Download,
  FileDown,
  Copy,
  Trash2,
  Quote,
  Check,
  ChevronRight,
  Undo2,
  Search,
  ChevronUp,
  ChevronDown,
  ShieldCheck,
  ArrowDown,
  LockKeyhole,
  CircleCheck,
  FileText,
  CornerDownRight,
  Highlighter,
  Info,
  NotebookPen,
};
export const $ = (id) => document.getElementById(id);
export const all = (rule, root = document) => [...root.querySelectorAll(rule)];
export function node(tag, cls = '', text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({
    class: 'ic',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.9,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': true,
  }))
    svg.setAttribute(k, v);
  for (const [tag, attrs] of icons[name] || []) {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
export function button(cls, text, handler, left = '', right = '') {
  const el = node('button', cls);
  el.type = 'button';
  if (left) el.append(icon(left));
  if (text) el.append(node('span', '', text));
  if (right) el.append(icon(right));
  if (handler) el.addEventListener('click', handler);
  return el;
}
export function initUI() {
  for (const i of all('[data-i]')) i.replaceWith(icon(i.dataset.i));
  for (const b of all('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close());
  for (const dlg of all('dialog')) {
    let outside = false;
    const backdrop = (e) => {
      const b = dlg.getBoundingClientRect();
      return (
        e.target === dlg &&
        (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      );
    };
    dlg.addEventListener('pointerdown', (e) => {
      outside = backdrop(e);
    });
    dlg.addEventListener('click', (e) => {
      if (outside && backdrop(e)) dlg.close();
      outside = false;
    });
  }
}
let timeout;
export function toast(text) {
  const t = $('toast');
  clearTimeout(timeout);
  t.textContent = text;
  t.hidden = false;
  timeout = setTimeout(() => {
    t.hidden = true;
  }, 3200);
}
export function show(id) {
  const dlg = $(id);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  return dlg;
}
export function report(id, message = '', success = false) {
  const el = $(id);
  el.classList.toggle('good', success);
  el.textContent = message;
  el.hidden = !message;
  if (message) requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
}
export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
