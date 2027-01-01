// Only the tab's live controller owns a key. No persistent state or article record includes it.
export const providers = {
  openai: {
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1',
    protocol: 'responses',
    model: 'gpt-5-mini',
  },
  anthropic: {
    label: 'Anthropic',
    endpoint: 'https://api.anthropic.com/v1',
    protocol: 'messages',
    model: 'claude-sonnet-4-6',
  },
  deepseek: {
    label: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/v1',
    protocol: 'chat',
    model: 'deepseek-flash',
  },
  qwen: {
    label: '通义千问',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    protocol: 'chat',
    model: 'qwen-plus',
  },
  gateway: { label: '自定义网关', endpoint: '', protocol: 'chat', model: '' },
};
export const protocols = {
  chat: { path: '/chat/completions', name: 'OpenAI Chat Completions' },
  responses: { path: '/responses', name: 'OpenAI Responses' },
  messages: { path: '/messages', name: 'Anthropic Messages' },
};
export const isLoopback = (host) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
export function endpoint(base, protocol) {
  if (!Object.hasOwn(protocols, protocol)) throw Error('请选择已支持的接口协议。');
  let u;
  try {
    u = new URL(String(base).trim());
  } catch {
    throw Error('请输入完整的模型服务地址，例如 https://api.openai.com/v1');
  }
  if (
    (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback(u.hostname))) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash
  )
    throw Error('接口地址须用 HTTPS，不能含账号或查询参数。本机地址可用 HTTP。');
  let path = u.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses|messages)$/i, '');
  if (!path) path = '/v1';
  u.pathname = path + protocols[protocol].path;
  return u.href;
}
export function configError(c) {
  try {
    const u = new URL(endpoint(c.endpoint, c.protocol));
    if (!c.model?.trim() || c.model.length > 200) return '请填写模型 ID。';
    if (!c.key?.trim() && !isLoopback(u.hostname)) return '请填写自己的 API Key。';
    if (c.key && /[^\x21-\x7e]/.test(c.key)) return '密钥中含空格或异常字符，请检查后再试。';
    if (u.hostname === 'api.anthropic.com' && c.protocol === 'responses')
      return 'Anthropic 官方地址请选 Messages。若使用 Responses 兼容网关，请同时改为对应地址。';
    if (u.hostname === 'api.openai.com' && c.protocol === 'messages')
      return 'OpenAI 官方地址请选 Chat Completions 或 Responses。';
    return '';
  } catch (e) {
    return e.message;
  }
}
export function makeRequest(config, system, user, limit = 2048) {
  const problem = configError(config);
  if (problem) throw Error(problem);
  const url = endpoint(config.endpoint, config.protocol);
  const headers = { 'Content-Type': 'application/json' };
  const body = { model: config.model.trim() };
  const key = (config.key || '').trim(),
    host = new URL(url).hostname;
  if (config.protocol === 'messages') {
    if (key) headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    if (host === 'api.anthropic.com') headers['anthropic-dangerous-direct-browser-access'] = 'true';
    body.system = system;
    body.messages = [{ role: 'user', content: user }];
    body.max_tokens = limit;
  } else {
    if (key) headers.Authorization = 'Bearer ' + key;
    if (config.protocol === 'responses') {
      body.instructions = system;
      body.input = user;
      body.store = false;
      body.max_output_tokens = Math.max(128, limit);
    } else {
      body.messages = [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ];
      if (host === 'api.openai.com') {
        body.max_completion_tokens = limit;
        body.store = false;
      } else body.max_tokens = limit;
    }
  }
  return {
    url,
    options: {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    },
  };
}
function fragment(a) {
  if (typeof a === 'string') return a;
  if (!Array.isArray(a)) return '';
  return a
    .filter(
      (c) =>
        typeof c === 'string' ||
        c?.type === 'text' ||
        c?.type === 'output_text' ||
        (!c?.type && typeof c?.text === 'string')
    )
    .map((c) => (typeof c === 'string' ? c : typeof c.text === 'string' ? c.text : ''))
    .join('');
}
export function extractReply(payload, protocol) {
  if (!payload || payload.error || payload.type === 'error' || payload.status === 'failed')
    throw Error('模型服务返回错误。检查协议、模型 ID 和账户权限。');
  if (
    payload.status === 'incomplete' ||
    payload.stop_reason === 'max_tokens' ||
    payload.choices?.[0]?.finish_reason === 'length'
  )
    throw Error('模型输出被截断。请缩短正文，或改用输出上限更高的模型。');
  let raw;
  if (protocol === 'messages') raw = fragment(payload.content);
  if (protocol === 'chat') raw = fragment(payload.choices?.[0]?.message?.content);
  if (protocol === 'responses')
    raw =
      fragment(payload.output_text) ||
      (Array.isArray(payload.output) ? payload.output : [])
        .filter((v) => v?.type === 'message' || Array.isArray(v?.content))
        .map((v) => fragment(v.content))
        .join('\n')
        .trim();
  if (!raw?.trim())
    throw Error('接口已响应，但没有返回可读文字。请确认模型支持文本回答、协议正确且未超出输出上限。');
  return raw.trim();
}
export const aborted = () => new DOMException('已取消', 'AbortError');
export function subSignal(signal, ms) {
  const c = new AbortController(),
    abort = () => c.abort();
  if (signal?.aborted) c.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const tm = setTimeout(() => c.abort(), ms);
  return {
    signal: c.signal,
    release() {
      clearTimeout(tm);
      signal?.removeEventListener('abort', abort);
    },
  };
}
export async function modelText(c, system, user, limit, signal, onToken) {
  const remote = c.engine === 'api';
  if (!remote && c.engine !== 'local') throw Error('未选择模型。');
  const { url, options } = remote
    ? makeRequest(c, system, user, limit)
    : {
        url: './api/local',
        options: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Map-Client': 'map-v1' },
          body: JSON.stringify({ system, user, maxTokens: limit }),
          redirect: 'error',
        },
      };
  const task = subSignal(signal, remote ? 160000 : 360000);
  try {
    let r;
    try {
      r = await fetch(url, { ...options, signal: task.signal });
    } catch (e) {
      if (signal?.aborted) throw aborted();
      if (task.signal.aborted) throw Error('等待模型超时，试试更短的正文或更快的模型。');
      throw Error(
        remote
          ? '浏览器无法连接该接口。请检查网络、地址以及服务端是否允许网页跨域请求（CORS）。密钥不会改发到代理。'
          : '本机服务未连接。请重新启动观点地图本地版。'
      );
    }
    if (!r.ok) {
      const err = {
        400: '请求格式与模型不匹配，请核对协议、模型 ID 和文章长度。',
        401: '密钥未通过验证，请重新填写 API Key。',
        402: '该模型账户额度不足。',
        403: '服务拒绝本次请求，请检查模型权限和浏览器直连限制。',
        404: '模型或接口路径不存在，请核对地址与协议。',
        413: '请求内容过长，请缩短原文。',
        422: '提供方无法处理请求，请核对模型 ID 与协议。',
        429: '模型请求太频繁或额度不足，请稍后再试。',
      };
      if (!remote) {
        const j = await r.json().catch(() => null);
        if (j?.error) throw Error(j.error);
      }
      throw Error((err[r.status] || '模型服务暂不可用，稍后重试。') + '（HTTP ' + r.status + '）');
    }
    if (remote) {
      const data = await r.json().catch(() => {
        throw Error('服务没有返回 JSON，请核对 API 地址，避免填成网站首页。');
      });
      return extractReply(data, c.protocol);
    }
    let out = '',
      buf = '';
    const reader = r.body.getReader(),
      dec = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      buf += dec.decode(value, { stream: !done });
      const rows = buf.split('\n');
      buf = done ? '' : rows.pop();
      for (const row of rows) {
        if (!row.trim()) continue;
        const v = JSON.parse(row);
        if (v.error) throw Error(v.error);
        if (typeof v.text === 'string') out = v.text;
        if (v.phase) onToken?.(v.phase, v.n, v.total);
      }
      if (done) break;
    }
    if (!out) throw Error('没有收到本机模型的完整结果，请重试。');
    return out;
  } catch (e) {
    if (signal?.aborted) throw aborted();
    if (task.signal.aborted) throw Error('模型响应超时。');
    throw e;
  } finally {
    task.release();
  }
}
export async function testConnection(config, signal) {
  const s = await modelText(
    config,
    'Return only the word OK.',
    'OK',
    config.engine === 'local' ? 20 : 512,
    signal
  );
  if (!s.trim()) throw Error('模型没有返回可读结果。');
  return '连接成功，已收到模型的文字响应。';
}
