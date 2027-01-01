import example from '../examples/校刊辩论-大学课堂.md';
import working from '../examples/四天工作制.md';
import { materialUnits, point, checkQuotes } from './analysis.js';
import { mergeMaterials } from './material.js';
import { readText } from './read.js';
export function sample() {
  return readText(working, { mode: 'md', source: '示例文章' });
}
export function demo() {
  const text = readText(example, { mode: 'md', source: '示例文章' });
  const doc = mergeMaterials(text, text.comments);
  const rows = materialUnits(doc);
  const locate = (s) => rows.find((r) => r.s.includes(s));
  function side(label, speaker, anchor, pairs) {
    const r = locate(anchor);
    return {
      label,
      speaker,
      claim: r.s,
      basis: point(r, r.s, '主张'),
      points: pairs.map(([anchor, text, kind = '理由']) => point(locate(anchor), text, kind)),
    };
  }
  const map = {
    title: doc.title,
    question: '学生该不该用 AI 写作业？',
    mode: 'debate',
    engine: '示例文章',
    quick: false,
    audited: false,
    notes: ['虚构示例。地图由人工对照原文和两条读者评论制作。'],
    sides: [
      side('允许使用', '写作中心的同学', '同学支持在作业中', [
        ['工具可以马上指出', '更快得到写作反馈'],
        ['空白页', '让初学者更容易起步'],
      ]),
      side('反对代写', '任课教师', '我反对让 AI', [
        ['成绩反映', '成绩难以反映真实能力'],
        ['跳过了寻找论据', '学生跳过了思考过程'],
      ]),
      side('有条件使用', '课程助教', '主张有条件地开放', [
        ['简短记录', '公开记录 AI 参与的步骤', '条件'],
        ['答辩中独立', '答辩时自己讲清思路', '条件'],
      ]),
    ],
  };
  if (!checkQuotes(doc, map)) throw Error('示例原文的引文索引已改变。');
  return { doc, map, demo: true, id: 'classroom', notes: { step: 0 }, time: 0 };
}
