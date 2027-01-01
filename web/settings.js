import { $, icon, show, report, toast } from './ui.js';
import { providers, protocols, isLoopback, endpoint, configError, testConnection } from './models.js';
export const config = { engine: 'quick', provider: 'openai', ...providers.openai, key: '' };
export const caps = { local: false, link: false };
const notes = {
  quick: '在浏览器里按关键词提取原句，适合先扫一遍。隐含的立场、反讽和复杂争议可能分不清。',
  api: '用模型拆解争议与理由，再核对引文。普通文章通常请求两次，长文会分段并增加调用费用。',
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
      config.engine = 'local';
      $('engine').querySelector('[value="local"]').hidden = false;
    }
  } catch {}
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
  $('engineNote').textContent = notes[engine];
  $('clearKey').hidden = engine !== 'api' && !config.key;
  preview();
}
export function initSettings(library, changed) {
  const dialog = $('settingsDlg');
  for (const [key, item] of Object.entries(providers)) $('vendor').add(new Option(item.label, key));
  for (const [key, item] of Object.entries(protocols)) $('protocol').add(new Option(item.name, key));
  const notify = (s = '', ok = false) => report('settingsNotice', s, ok);
  let origin = '',
    task;
  const originOf = () => {
    try {
      return new URL($('base').value).origin;
    } catch {
      return '';
    }
  };
  const cancelTest = () => {
    task?.abort();
    task = null;
    $('testModel').disabled = false;
  };
  const clear = () => {
    cancelTest();
    notify();
  };
  function open() {
    clear();
    fill(config);
    toggleEye(false);
    origin = originOf();
    $('storeNotes').checked = library.remember;
    $('engine').value = config.engine;
    showType();
    show('settingsDlg');
  }
  dialog.onclose = () => {
    if (!dialog.open) {
      cancelTest();
      $('secret').value = '';
      toggleEye(false);
    }
  };
  $('eye').onclick = () => toggleEye($('secret').type === 'password');
  $('engine').onchange = () => {
    clear();
    showType();
  };
  $('vendor').onchange = () => {
    clear();
    const id = $('vendor').value;
    fill({ provider: id, ...providers[id] });
    toggleEye(false);
    origin = originOf();
    preview();
  };
  $('base').oninput = () => {
    clear();
    const current = originOf();
    if (origin !== current && $('secret').value) {
      $('secret').value = '';
      toggleEye(false);
      notify('地址已改变。请核对新的域名，再输入对应的密钥。');
    }
    origin = current;
    preview();
  };
  $('protocol').onchange = () => {
    clear();
    preview();
  };
  $('secret').oninput = () => {
    clear();
    origin = originOf();
  };
  $('model').oninput = clear;
  $('clearKey').onclick = () => {
    clear();
    config.key = '';
    $('secret').value = '';
    toggleEye(false);
    if (config.engine === 'api') config.engine = caps.local ? 'local' : 'quick';
    changed();
    notify('本页的密钥已清除。', true);
  };
  $('testModel').onclick = async () => {
    const c = configFromFields(),
      error = configError(c);
    if (error) {
      notify(error);
      return;
    }
    clear();
    task = new AbortController();
    const job = task;
    $('testModel').disabled = true;
    notify('正在请求模型…', true);
    try {
      const s = await testConnection(c, job.signal);
      if (task === job) notify(s, true);
    } catch (e) {
      if (task === job) notify(e.message);
    } finally {
      if (task === job) cancelTest();
    }
  };
  $('applySettings').onclick = () => {
    const c = configFromFields();
    if (c.engine === 'api') {
      const issue = configError(c);
      if (issue) {
        notify(issue);
        return;
      }
    }
    try {
      library.configure($('storeNotes').checked);
    } catch (e) {
      notify(e.message);
      return;
    }
    if (c.engine === 'api') Object.assign(config, c);
    else {
      config.engine = c.engine;
      config.key = '';
    }
    $('secret').value = '';
    cancelTest();
    changed();
    dialog.close();
    if (!$('importDlg').open) toast('设置已保存。' + (config.engine === 'api' ? '密钥只用于本页。' : ''));
  };
  window.addEventListener('pagehide', () => {
    cancelTest();
    $('secret').value = '';
    config.key = '';
    if (config.engine === 'api') config.engine = caps.local ? 'local' : 'quick';
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      if (dialog.open) dialog.close();
      changed();
    }
  });
  return open;
}
