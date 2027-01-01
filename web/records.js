import { checkQuotes } from './analysis.js';
import { publicUrl } from './read.js';
import { toast } from './ui.js';
const ID = 'opinion-map-v1';
const choice = 'opinion-map-store';
const localChoice = () => {
  try {
    return localStorage.getItem(choice) === 'yes';
  } catch {
    return false;
  }
};
function connect() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(ID, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('articles', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onblocked = r.onerror = () => reject(new Error('浏览器的本地存储不可用。'));
  });
}
function valid(e) {
  try {
    if (
      !e ||
      typeof e.id !== 'string' ||
      !Number.isFinite(e.time) ||
      !e.doc?.paragraphs?.length ||
      !e.notes ||
      !Array.isArray(e.map?.sides) ||
      e.map.sides.length > 6
    )
      return false;
    if (e.doc.url) publicUrl(e.doc.url);
    return checkQuotes(e.doc, e.map);
  } catch {
    return false;
  }
}
// Session-only unless the reader opts in. Never serialize connection settings.
export class Library {
  rows = [];
  remember = localChoice();
  db = null;
  pending = 0;
  failed = false;
  async load() {
    try {
      this.db = await connect();
      const r = this.db.transaction('articles').objectStore('articles').getAll();
      const rows = await new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      this.rows = rows
        .filter(valid)
        .sort((a, b) => b.time - a.time)
        .slice(0, 20);
    } catch {
      this.db = null;
      this.remember = false;
    }
  }
  configure(remember) {
    if (remember && !this.db) throw Error('无法在此浏览器保存记录。可以关闭保存，仅在本页使用。');
    this.commit();
    try {
      localStorage.setItem(choice, remember ? 'yes' : 'no');
    } catch {
      if (remember) throw Error('请允许本站使用本地存储。');
    }
    this.remember = remember;
  }
  update(rec, delay = false) {
    if (!rec || (rec.demo && !rec.time && rec.notes.choice == null)) return;
    rec.time = Date.now();
    this.rows = [rec, ...this.rows.filter((r) => r.id !== rec.id)].slice(0, 20);
    if (this.remember) {
      if (this.last && this.last.id !== rec.id) this.commit();
      this.last = rec;
      clearTimeout(this.pending);
      if (delay) this.pending = setTimeout(() => this.commit(), 260);
      else this.commit();
    }
  }
  commit() {
    clearTimeout(this.pending);
    if (!this.last || !this.db) return;
    const { doc, map, demo, id, notes, time } = this.last;
    this.last = null;
    this.write((store) => {
      store.put({ id, time, doc, map, demo: !!demo, notes });
      const query = store.getAll();
      query.onsuccess = () => {
        for (const old of query.result.sort((a, b) => b.time - a.time).slice(20)) store.delete(old.id);
      };
    });
  }
  delete(id) {
    if (!id || this.last?.id === id) {
      clearTimeout(this.pending);
      this.last = null;
    }
    this.rows = id ? this.rows.filter((r) => r.id !== id) : [];
    if (this.db) this.write((s) => (id ? s.delete(id) : s.clear()));
  }
  write(fn) {
    const fail = () => {
      if (!this.failed) toast('无法更新浏览器存储。请先导出笔记。');
      this.failed = true;
      this.remember = false;
    };
    try {
      const tx = this.db.transaction('articles', 'readwrite');
      tx.onabort = fail;
      fn(tx.objectStore('articles'));
    } catch {
      fail();
    }
  }
}
