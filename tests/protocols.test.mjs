import test from 'node:test';
import assert from 'node:assert/strict';
import { endpoint, providers, makeRequest, configError, extractReply, modelText } from '../web/models.js';
const config = (protocol = 'responses') => ({
  engine: 'api',
  ...providers[protocol === 'messages' ? 'anthropic' : 'openai'],
  protocol,
  key: 'example-only',
});

test('Base URL, complete paths and custom prefixes are normalized exactly once', () => {
  assert.equal(endpoint('https://api.openai.com', 'chat'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(
    endpoint('https://api.openai.com/v1/chat/completions/', 'responses'),
    'https://api.openai.com/v1/responses'
  );
  assert.equal(
    endpoint('https://example.org/service/v1/responses', 'messages'),
    'https://example.org/service/v1/messages'
  );
  assert.equal(endpoint('http://127.0.0.1:8080/v1/', 'chat'), 'http://127.0.0.1:8080/v1/chat/completions');
  for (const s of [
    'http://example.org',
    'https://id@example.org',
    'https://example.org?key=secret',
    'file:///tmp',
    'javascript:alert(0)',
  ])
    assert.throws(() => endpoint(s, 'chat'));
  assert.ok(configError({ ...config(), key: '' }));
  assert.equal(configError({ ...config(), endpoint: 'http://localhost:8190/v1', key: '' }), '');
  assert.ok(configError({ ...config(), protocol: 'messages' }));
  assert.ok(configError({ ...config('messages'), protocol: 'responses' }));
});
for (const kind of ['messages', 'responses', 'chat'])
  test('Sends only required headers and body formats for ' + kind, () => {
    const { url, options } = makeRequest(config(kind), 'sys', 'data', 1024),
      b = JSON.parse(options.body);
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.ok(!options.body.includes('example-only') && !url.includes('example-only'));
    if (kind === 'messages') {
      assert.match(url, /\/v1\/messages$/);
      assert.equal(options.headers['x-api-key'], 'example-only');
      assert.equal(options.headers['anthropic-version'], '2023-06-01');
      assert.equal(options.headers['anthropic-dangerous-direct-browser-access'], 'true');
      assert.equal(b.system, 'sys');
      assert.equal(b.messages[0].content, 'data');
      assert.equal(b.max_tokens, 1024);
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(
        extractReply(
          {
            content: [
              { type: 'thinking', thinking: 'ignored' },
              { type: 'text', text: 'ok' },
            ],
          },
          kind
        ),
        'ok'
      );
    } else {
      assert.equal(options.headers.Authorization, 'Bearer example-only');
      assert.equal(options.headers['x-api-key'], undefined);
      assert.equal(b.store, false);
      if (kind === 'responses') {
        assert.match(url, /\/v1\/responses$/);
        assert.equal(b.instructions, 'sys');
        assert.equal(b.input, 'data');
        assert.equal(b.max_output_tokens, 1024);
        assert.equal(
          extractReply(
            {
              output: [
                { type: 'reasoning' },
                { type: 'message', content: [{ type: 'output_text', text: 'ok' }] },
              ],
            },
            kind
          ),
          'ok'
        );
        assert.equal(extractReply({ output_text: 'plain' }, kind), 'plain');
      } else {
        assert.match(url, /\/v1\/chat\/completions$/);
        assert.deepEqual(b.messages, [
          { role: 'system', content: 'sys' },
          { role: 'user', content: 'data' },
        ]);
        assert.equal(b.max_completion_tokens, 1024);
        assert.equal(extractReply({ choices: [{ message: { content: 'hello' } }] }, kind), 'hello');
        assert.equal(
          extractReply({ choices: [{ message: { content: [{ type: 'text', text: 'hello' }] } }] }, kind),
          'hello'
        );
      }
    }
    assert.throws(() => extractReply({ error: { message: 'no' } }, kind));
    assert.throws(() => extractReply({}, kind));
  });
test('Custom gateways work with any of the three protocols', () => {
  for (const type of ['messages', 'chat', 'responses']) {
    const c = { ...config(type), endpoint: 'https://example.org/openai/v1' };
    const r = makeRequest(c, 's', 'd', 1024);
    assert.equal(new URL(r.url).host, 'example.org');
    assert.equal(r.options.headers['anthropic-dangerous-direct-browser-access'], undefined);
  }
});
test('Provider error content is not echoed into the UI and the request is never retried at another host', async (t) => {
  const mock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{"error":"example-only"}', { status: 401 })
  );
  await assert.rejects(
    modelText(config(), 'a', 'b', 128),
    (err) => /401/.test(err.message) && !err.message.includes('example-only')
  );
  assert.equal(mock.mock.callCount(), 1);
});

test('Incomplete provider responses cannot pass as successful model output', () => {
  assert.throws(() => extractReply({ status: 'incomplete', output_text: 'partial' }, 'responses'), /截断/);
  assert.throws(
    () => extractReply({ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'partial' }] }, 'messages'),
    /截断/
  );
  assert.throws(
    () => extractReply({ choices: [{ finish_reason: 'length', message: { content: 'partial' } }] }, 'chat'),
    /截断/
  );
});
