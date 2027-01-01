import { $, icon, show, report, toast } from './ui.js';
import { providers, protocols, isLoopback, endpoint, configError, testConnection } from './models.js';
export const config = { engine: 'unset', provider: 'openai', ...providers.openai, key: '' };
export const caps = { local: false, link: false };
const notes = {
  api: '首次连接只发送一条测试消息，可能产生少量费用。确认预览后才会发送正文和所选评论。',
  local: '用这台 Mac 上的 Qwen3 4B 阅读并核对，模型处理时无需联网。长文需要多等一会儿。',
};
export async function detectLocal() {
  if (!isLoopback(location.hostname)) return;
  try {
    const r = await fetch('./api/health', {
      signal: AbortSignal.timeout(1900),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    const v = r.ok && (await r.json());
    if (v?.app !== 'opinion-map') return;
    caps.link = v.link === true;
    if (v.local === true) {
      caps.local = true;
      if (config.engine === 'unset') config.engine = 'local';
      const localOption = $('engine').querySelector('[value="local"]');
      localOption.disabled = false;
      localOption.textContent = '本机模型（Qwen3 4B）';
    }
  } catch {}
}
export function aiReady() {
  return config.engine === 'local'
    ? caps.local
    : config.engine === 'api' && config.verified === true && !configError(config);
}
function fill(c) {
  $('vendor').value = c.provider;
  $('protocol').value = c.protocol;
  $('base').value = c.endpoint;
  $('model').value = c.model;
  $('secret').value = c.key || '';
}
function configFromFields() {
  return {
    engine: $('engine').value,
    provider: $('vendor').value,
    protocol: $('protocol').value,
    endpoint: $('base').value.trim(),
    model: $('model').value.trim(),
    key: $('secret').value.trim(),
  };
}
function preview() {
  const pv = $('endpoint'),
    c = configFromFields();
  try {
    pv.textContent = 'POST ' + endpoint(c.endpoint, c.protocol);
    pv.classList.remove('bad');
  } catch (e) {
    pv.textContent = e.message;
    pv.classList.add('bad');
  }
}
function toggleEye(visible) {
  $('secret').type = visible ? 'text' : 'password';
  $('eye').setAttribute('aria-label', visible ? '隐藏密钥' : '显示密钥');
  $('eye').replaceChildren(icon(visible ? 'EyeOff' : 'Eye'));
}
function showType() {
  const engine = $('engine').value;
  $('modelDetail').hidden = engine !== 'api';
  $('testModel').hidden = engine !== 'api';
  $('engineNote').textContent = notes[engine];
  $('clearKey').hidden = !config.key && !$('secret').value;
  preview();
}
export function initSettings(library, changed) {
  const dialog = $('settingsDlg');
  for (const [key, item] of Object.entries(providers)) $('vendor').add(new Option(item.label, key));
  for (const [key, item] of Object.entries(protocols)) $('protocol').add(new Option(item.name, key));
  const notify = (s = '', ok = false) => report('settingsNotice', s, ok);
  let origin = '',
    task,
    validated = null,
    next = null;
  function originOf() {
    try {
      return new URL($('base').value).origin;
    } catch {
      return '';
    }
  }
  const matches = (a, b) =>
    a && ['engine', 'provider', 'protocol', 'endpoint', 'model', 'key'].every((k) => a[k] === b[k]);
  function controls() {
    const c = configFromFields(),
      testing = !!task;
    $('testModel').disabled = testing;
    $('applySettings').disabled = testing;
    $('applySettings').textContent = testing
      ? '正在连接…'
      : next
        ? matches(validated, c) || c.engine === 'local'
          ? '继续导入'
          : '连接并继续'
        : c.engine === 'api' && !matches(validated, c)
          ? '连接并保存'
          : '保存设置';
    $('clearKey').hidden = !config.key && !$('secret').value;
  }
  function cancelTest() {
    task?.abort();
    task = null;
    controls();
  }
  function edited() {
    validated = null;
    cancelTest();
    notify();
  }
  function open(resume = null) {
    next = typeof resume === 'function' ? resume : null;
    fill(config);
    toggleEye(false);
    origin = originOf();
    $('setTitle').textContent = next ? '先连接 AI，再导入文章' : '分析设置';
    $('storeNotes').checked = library.remember;
    $('engine').value = config.engine === 'local' && caps.local ? 'local' : 'api';
    validated = aiReady() ? { ...config } : null;
    showType();
    cancelTest();
    notify();
    show('settingsDlg');
    $('settingsScroll').scrollTop = 0;
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    next = null;
    validated = null;
    $('secret').value = '';
    toggleEye(false);
    cancelTest();
  });
  $('eye').onclick = () => toggleEye($('secret').type === 'password');
  $('engine').onchange = () => {
    edited();
    showType();
  };
  $('vendor').onchange = () => {
    const id = $('vendor').value;
    fill({ provider: id, ...providers[id] });
    toggleEye(false);
    origin = originOf();
    edited();
    preview();
  };
  $('base').oninput = () => {
    const current = originOf(),
      changedHost = origin !== current && $('secret').value;
    if (changedHost) {
      $('secret').value = '';
      toggleEye(false);
    }
    origin = current;
    edited();
    preview();
    if (changedHost) notify('地址已改变。请核对新的域名，再输入对应的密钥。');
  };
  $('protocol').onchange = () => {
    edited();
    preview();
  };
  $('secret').oninput = () => {
    edited();
    origin = originOf();
  };
  $('model').oninput = edited;
  function forget() {
    config.key = '';
    config.verified = false;
    if (config.engine === 'api') config.engine = caps.local ? 'local' : 'unset';
    $('secret').value = '';
    toggleEye(false);
    validated = null;
    cancelTest();
  }
  $('clearKey').onclick = () => {
    forget();
    changed();
    notify('本页的密钥已清除。', true);
  };
  async function verify(c) {
    const problem = configError(c);
    if (problem) {
      notify(problem);
      return false;
    }
    const job = (task = new AbortController());
    validated = null;
    controls();
    notify('正在连接模型，测试不包含文章和评论。', true);
    try {
      const message = await testConnection(c, job.signal);
      if (task !== job || !dialog.open || !matches(c, configFromFields())) return false;
      validated = c;
      notify(message, true);
      return true;
    } catch (e) {
      if (task === job) notify(e.message);
      return false;
    } finally {
      if (task === job) {
        task = null;
        controls();
      }
    }
  }
  $('testModel').onclick = () => verify(configFromFields());
  $('applySettings').onclick = async () => {
    if (task) return;
    const c = configFromFields();
    if (c.engine === 'api') {
      if (!matches(validated, c) && !(await verify(c))) return;
      if (!dialog.open || !matches(c, configFromFields())) return;
    } else if (c.engine !== 'local' || !caps.local) {
      notify('请选择可用的 AI 模型。');
      return;
    }
    try {
      library.configure($('storeNotes').checked);
    } catch (e) {
      notify(e.message);
      return;
    }
    if (c.engine === 'api') Object.assign(config, c, { verified: true });
    else {
      forget();
      config.engine = 'local';
    }
    $('secret').value = '';
    validated = null;
    const resume = next;
    next = null;
    changed();
    dialog.close();
    if (resume) resume();
    else if (!$('importDlg').open)
      toast(config.engine === 'api' ? 'AI 已连接，密钥只用于本页。' : '已启用本机 AI 模型。');
  };
  window.addEventListener('pagehide', () => {
    next = null;
    forget();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      if (dialog.open) dialog.close();
      changed();
    }
  });
  return open;
}
