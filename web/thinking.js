import { $, node, button, icon } from './ui.js';
import { palette } from './map.js';
export function choices(m) {
  if (m.mode === 'single')
    return [
      ['yes', '认同这个主张'],
      ['some', '有条件地认同'],
      ['no', '不认同'],
      ['wait', '还不能判断'],
    ];
  const cards = m.sides.map((s, i) => [String(i), s.label]);
  return cards.concat([['other', m.mode === 'info' ? '我想追问别的细节' : '我有别的看法']]);
}
export function selected(rec) {
  const c = choices(rec.map).find(([id]) => id === rec.notes.choice);
  return c?.[1] || '';
}
export function questions(rec) {
  const { map, notes } = rec;
  if (map.mode === 'info') return ['你想追问哪一点？', '你还需要知道什么？', '你会怎样核实它？'];
  if (map.mode === 'single') {
    if (notes.choice === 'wait') return ['你认同吗？', '哪一点还没说服你？', '什么证据能帮你判断？'];
    return ['你认同吗？', '为什么这样判断？', '什么会让你改主意？'];
  }
  return ['你站哪一边？', notes.choice === 'other' ? '那你怎么看？' : '为什么选这一边？', '什么会让你改主意？'];
}
function stepHead(step) {
  const head = node('div', 'thoughtHead');
  const name = node('h2');
  name.append(icon('Pencil'), document.createTextNode('我的思考'));
  const line = node('div', 'steps');
  line.setAttribute('aria-label', step === 3 ? '思考完成' : '第 ' + (step + 1) + ' 步，共 3 步');
  for (let i = 0; i < 3; i++) line.append(node('span', i <= step ? 'lit' : ''));
  head.append(name, line);
  return head;
}
const tint = (el, i) => {
  const [ink, , lite] = palette[i % 5];
  el.style.setProperty('--ink', ink);
  el.style.setProperty('--lite', lite);
  return el;
};
function cite(item, go, full = false) {
  const b = button('cite' + (full ? ' full' : ''), '', () => go(item));
  const lead = node('span', 'citeLabel');
  lead.append(
    icon(item.comment ? 'MessageCircle' : 'Quote'),
    document.createTextNode(
      (item.comment ? '评论 ' + item.comment : '第 ' + (item.p + 1) + ' 段') + ' · ' + item.kind
    ),
    icon('ArrowUpRight')
  );
  b.append(lead, node('span', 'quoteText', item.quote));
  return b;
}
export class Thinking {
  constructor(host, actions) {
    this.host = host;
    this.actions = actions;
  }
  show(record) {
    this.rec = record;
    this.render();
  }
  evidence(i, j) {
    const s = this.rec.map.sides[i],
      p = s.points[j];
    if (!s) return;
    const a = this.actions,
      back = () => a.dismiss();
    const pane = tint(node('section', 'detailPane'), i);
    const top = node('div', 'spread detailTop');
    top.append(
      button(
        'smallLink',
        matchMedia('(max-width: 820px)').matches ? '回到地图' : '回到我的思考',
        back,
        'ArrowLeft'
      )
    );
    const exit = button('iconBtn', '', back, 'X');
    exit.setAttribute('aria-label', '关闭引文');
    top.append(exit);
    const speaker = s.speaker && s.speaker !== '文中' && s.speaker !== '原文' ? s.speaker : '';
    const side = node('span', 'sideLabel', s.label);
    pane.append(top, side);
    const evidence = p || s.basis || s.points[0];
    const person = evidence.comment ? this.rec.doc.comments?.[evidence.comment - 1] : null;
    if (person)
      pane.append(
        node('div', 'speaker', (person.isAuthor ? '作者回复 · ' : '评论 · ') + (person.by || '匿名读者'))
      );
    else if (speaker && !s.basis?.comment) pane.append(node('div', 'speaker', speaker));
    if (p) {
      pane.append(node('h2', 'detailTitle', p.text), cite(p, a.source, true));
      if (s.basis && s.basis.ref !== p.ref) {
        pane.append(
          node('h3', 'detailMinor', '它对应的主张'),
          node('p', 'claimText', s.claim),
          button(
            'smallLink',
            s.basis.comment ? '查看评论 ' + s.basis.comment : '查看第 ' + (s.basis.p + 1) + ' 段',
            () => a.source(s.basis),
            'BookOpen',
            'ArrowUpRight'
          )
        );
      }
    } else {
      pane.append(node('h2', 'detailTitle', s.claim));
      if (s.basis) pane.append(cite(s.basis, a.source, true));
    }
    const others = s.points.map((p, k) => [p, k]).filter(([, k]) => k !== j);
    if (others.length) {
      pane.append(node('h3', 'detailMinor', p ? '同一分支的其他依据' : '这条分支的依据'));
      for (const [item, k] of others)
        pane.append(button('morePoint', item.text, () => a.pick(i, k), 'CornerDownRight', 'ChevronRight'));
    }
    pane.append(
      button(
        'btn blue fullBtn',
        (p || s.basis || s.points[0]).comment ? '在评论中查看' : '在原文中查看',
        () => a.source(p || s.basis || s.points[0]),
        'BookOpen',
        'ArrowUpRight'
      )
    );
    this.host.replaceChildren(pane);
    this.host.scrollTop = 0;
    top.firstElementChild.focus({ preventScroll: true });
  }
  setStep(n) {
    this.rec.notes.step = n;
    this.actions.save();
    this.render();
    const first = this.host.querySelector('textarea') || this.host.querySelector('h3');
    if (first) {
      first.tabIndex = first.tagName === 'TEXTAREA' ? 0 : -1;
      first.focus({ preventScroll: true });
    }
  }
  render() {
    const root = this.host,
      { map: m, notes: n } = this.rec,
      a = this.actions;
    const step = n.step || 0,
      qs = questions(this.rec);
    const info = m.mode === 'info',
      single = m.mode === 'single';
    const box = node('section', 'thinking step' + step);
    box.append(stepHead(step));
    const main = node('div', 'thinkMain'),
      bottom = node('div', 'thinkBottom');
    const alert = node('div', 'inlineAlert');
    alert.setAttribute('role', 'alert');
    const next = button(
      'btn blue forward',
      step === 2 ? '收好我的判断' : step === 3 ? '导出笔记' : '继续思考',
      () => {
        if (step === 0 && n.choice == null) {
          alert.textContent = info ? '先选一个值得核实的要点。' : '先选最接近你想法的一项。';
          main.querySelector('input')?.focus();
          return;
        }
        if ((step === 1 && !n.reason?.trim()) || (step === 2 && !n.change?.trim())) {
          alert.textContent = '先写下自己的想法，一句话就好。';
          main.querySelector('textarea')?.focus();
          return;
        }
        if (step === 3) {
          a.export();
          return;
        }
        this.setStep(step + 1);
      },
      '',
      step === 2 ? 'Check' : step === 3 ? 'Download' : 'ArrowRight'
    );
    if (step === 0) {
      const img = node('img', 'thinker');
      img.src = './art/thinker.webp';
      img.alt = '';
      img.draggable = false;
      main.append(img, node('h3', 'ask', qs[0]));
      if (single || info)
        main.append(node('p', 'askNote', single ? '图中只找到一方的主张。' : '文中没有明确的立场交锋。'));
      const options = node('div', 'choices');
      options.setAttribute('role', 'radiogroup');
      options.setAttribute('aria-label', qs[0]);
      for (const [id, text] of choices(m)) {
        const lab = node('label', 'choice');
        const input = node('input');
        input.type = 'radio';
        input.name = 'opinion';
        input.value = id;
        input.checked = n.choice === id;
        input.onchange = () => {
          n.choice = id;
          n.challenge = 0;
          alert.textContent = '';
          a.save();
        };
        lab.append(input, node('span', '', text));
        options.append(lab);
      }
      main.append(options);
    } else if (step < 3) {
      main.append(button('smallLink prev', '上一步', () => this.setStep(step - 1), 'ArrowLeft'));
      const tag = node('div', 'currentPick');
      tag.append(node('small', '', info ? '我想核实' : '我的选择'), node('strong', '', selected(this.rec)));
      main.append(tag, node('h3', 'ask', qs[step]));
      if (step === 1) {
        const prompt = info
          ? '哪项信息还不够具体，或与你知道的情况有出入？'
          : n.choice === 'other'
            ? '也可以暂时不选边。你会怎么划分这个问题？'
            : n.choice === 'wait'
              ? '写下你还缺的那部分信息。'
              : '哪条理由最有分量？它和你的经验有什么关系？';
        main.append(node('p', 'prompt', prompt));
        const target = m.sides[Number(n.choice)] || (single || info ? m.sides[0] : null);
        if (target?.basis) main.append(cite(target.basis, a.source));
      } else {
        const candidates = m.sides.flatMap((s, i) =>
          String(i) === n.choice && m.mode === 'debate' ? [] : s.points.map((item) => ({ item, s, i }))
        );
        if (candidates.length) {
          const pos = (n.challenge || 0) % candidates.length,
            { item, s, i } = candidates[pos];
          const line = node('div', 'spread challengeHead');
          line.append(
            node(
              'span',
              '',
              info ? '再核对一处' : m.mode === 'debate' && n.choice !== 'other' ? '看看另一边' : '再看一条原文'
            )
          );
          if (candidates.length > 1)
            line.append(
              button(
                'smallLink',
                '换一条',
                () => {
                  n.challenge = pos + 1;
                  a.save();
                  this.render();
                },
                'RefreshCw'
              )
            );
          const card = tint(node('div', 'challenge'), i);
          card.append(node('b', '', s.label), cite(item, a.source));
          main.append(line, card);
        }
        main.append(
          node(
            'p',
            'prompt',
            info
              ? '你会去哪里找证据？怎样才能判断它可靠？'
              : '如果发现了什么事实，或哪条前提发生变化，你愿意重新判断？'
          )
        );
      }
      const field = step === 1 ? 'reason' : 'change',
        input = node('textarea', 'noteText');
      input.rows = step === 1 ? 5 : 4;
      input.maxLength = 4000;
      input.placeholder = '在这里写下你的想法…';
      input.setAttribute('aria-label', qs[step]);
      input.value = n[field] || '';
      input.oninput = () => {
        n[field] = input.value;
        alert.textContent = '';
        a.save(true);
      };
      input.onkeydown = (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          next.click();
        }
      };
      main.append(input);
    } else {
      const title = node('h3', 'ask');
      title.append(icon('CircleCheck'), document.createTextNode('我的判断'));
      main.append(title);
      [selected(this.rec), n.reason, n.change].forEach((str, i) => {
        const note = node('div', 'finalNote');
        const row = node('div', 'spread');
        row.append(
          node('small', '', qs[i]),
          button('smallLink', '修改', () => this.setStep(i), 'PencilLine')
        );
        note.append(row, node('p', '', str));
        main.append(note);
      });
    }
    bottom.append(alert, next);
    const tip =
      step === 0
        ? '你的判断，留给你自己写。'
        : step === 3
          ? a.remember()
            ? '笔记已保存在这个浏览器。'
            : '仅保留在本页，关闭前请导出。'
          : '你的想法不会发送给模型。';
    bottom.append(node('div', 'thoughtCaption', tip));
    box.append(main, bottom);
    root.replaceChildren(box);
    root.scrollTop = 0;
  }
}
