import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';

async function startup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'creator-test-'));
  const fixture = await readFile(new URL('./mock-providers.fixture', import.meta.url), 'utf8');
  const child = spawn(process.execPath, ['--import', 'data:text/javascript;base64,' + Buffer.from(fixture).toString('base64'),
    fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, WORKSPACE_DIR: directory, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exit = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exit;
    await rm(directory, { recursive: true, force: true });
  });
  const address = await Promise.race([
    once(child.stdout, 'data').then(([chunk]) => String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]),
    exit.then(() => { throw new Error('Test server exited before starting.'); }),
  ]);
  assert.ok(address);
  const get = path => fetch(address + path, { redirect: 'manual' });
  const mutation = (path, payload, method = 'POST') => fetch(address + path, {
    method, headers: { Origin: address, 'x-workspace-request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { address, get, mutation, directory };
}

test('clean startup, item persistence, source links, and blocked cross-origin requests', async t => {
  const { address, get, mutation, directory } = await startup(t);
  const initial = await (await get('/api/workspace')).json();
  assert.equal(initial.items.length, 1);
  assert.ok(initial.providers.every(provider => ['disconnected', 'guide'].includes(provider.status)));
  const failedRun = await mutation('/api/runs', { action: 'youtube.channel', values: {} });
  assert.equal(failedRun.status, 409);
  assert.equal((await mutation('/api/sources', { title: 'Unsafe', url: 'javascript:alert(1)' })).status, 400);
  const result = await mutation('/api/items', { title: 'New video', stage: 'Idea', date: '2027-01-15' });
  assert.equal(result.status, 200);
  const item = await result.json();
  const saved = JSON.parse(await readFile(join(directory, 'records.json'), 'utf8'));
  assert.equal(saved.items.find(row => row.id === item.id).title, 'New video');
  assert.equal((await mutation('/api/items/' + item.id, {}, 'DELETE')).status, 200);
  const exported = await (await get('/api/export')).json();
  assert.equal(exported.items.length, 1);
  assert.equal((await fetch(address + '/api/items', {
    method: 'POST', headers: { Origin: 'https://elsewhere.invalid', 'x-workspace-request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(item),
  })).status, 403);
});

test('one API works independently, requires individual approval and isolates an expired key', async t => {
  const { directory, get, mutation } = await startup(t);
  await mutation('/api/connections/openai', { key: 'synthetic-test-key', model: 'fake-model' });
  assert.equal((await mutation('/api/connections/openai/test', {})).status, 200);
  const response = await get('/api/workspace');
  assert.doesNotMatch(await response.text(), /synthetic-test-key/);
  assert.equal((await stat(join(directory, 'connections.json'))).mode & 0o777, 0o600);
  const request = async () => (await mutation('/api/runs', {
    action: 'openai.text', values: { task: 'Draft', prompt: 'A sample production script' },
  })).json();

  async function waitForRun(id) {
    for (let step = 0; step < 40; step += 1) {
      const workspace = await (await get('/api/workspace')).json();
      const run = workspace.runs.find(row => row.id === id);
      if (run.status !== 'running') return run;
      await wait(25);
    }
    assert.fail('Run did not finish.');
  }

  const first = await request();
  assert.equal(first.status, 'approval');
  assert.equal((await mutation('/api/runs/' + first.id + '/approve', {})).status, 202);
  assert.equal((await mutation('/api/runs/' + first.id + '/approve', {})).status, 409);
  assert.equal((await waitForRun(first.id)).result.text, 'Example output');

  const second = await request();
  await mutation('/api/runs/' + second.id + '/approve', {});
  assert.equal((await waitForRun(second.id)).status, 'failed');
  const workspace = await (await get('/api/workspace')).json();
  assert.equal(workspace.providers.find(row => row.id === 'openai').status, 'error');
  assert.equal(workspace.providers.find(row => row.id === 'instagram').status, 'disconnected');
  assert.equal(workspace.items.length, 1);

  const pending = await request();
  await mutation('/api/connections/openai', {}, 'DELETE');
  assert.equal((await mutation('/api/runs/' + pending.id + '/approve', {})).status, 409);
  assert.equal((await mutation('/api/runs/' + pending.id + '/reject', {})).status, 200);
});

test('Google OAuth scopes, PKCE, state and replay protection', async t => {
  const { get, mutation } = await startup(t);
  await mutation('/api/connections/youtube', { clientId: 'sample-client-id', clientSecret: 'sample-client-secret' });
  const authorize = await (await mutation('/api/connections/youtube/authorize', {})).json();
  const url = new URL(authorize.url);
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('scope').includes('youtube.upload'));
  assert.ok(!url.searchParams.get('scope').includes('drive.file'));
  assert.equal((await get('/oauth/google?code=sample&state=fake')).headers.get('location'), '/?oauth=retry#connections');
  const callback = '/oauth/google?code=sample&state=' + url.searchParams.get('state');
  assert.equal((await get(callback)).headers.get('location'), '/?oauth=connected#connections');
  assert.equal((await get(callback)).headers.get('location'), '/?oauth=retry#connections');
  assert.equal((await mutation('/api/connections/youtube/test', {})).status, 200);
  const response = await get('/api/workspace');
  assert.doesNotMatch(await response.text(), /sample-client-secret|synthetic-access-token|synthetic-refresh-token/);
});

test('an approved delivery can be scheduled and canceled without sending it', async t => {
  const { get, mutation } = await startup(t);
  await mutation('/api/connections/instagram', { key: 'synthetic-instagram-token' });
  const schedule = new Date(Date.now() + 3_600_000).toISOString();
  const response = await mutation('/api/runs', {
    action: 'instagram.reel', values: { url: 'https://example.com/sample.mp4', caption: 'Sample' }, schedule,
  });
  assert.equal(response.status, 202);
  const run = await response.json();
  assert.equal(run.status, 'approval');
  const approved = await (await mutation('/api/runs/' + run.id + '/approve', {})).json();
  assert.equal(approved.status, 'scheduled');
  assert.equal(approved.schedule, schedule);
  assert.equal((await mutation('/api/runs/' + run.id + '/cancel', {})).status, 200);
  assert.equal((await mutation('/api/runs/' + run.id + '/approve', {})).status, 409);
  const workspace = await (await get('/api/workspace')).json();
  assert.equal(workspace.runs[0].status, 'cancelled');
});

test('ChatGPT registration validates signed identity, refreshes securely, and streams one Persian text task', async t => {
  const { get, mutation } = await startup(t);
  const workspace = () => get('/api/workspace').then(response => response.json());
  const start = async (account = '') => {
    const response = await mutation('/api/connections/chatgpt/authorize', { account });
    assert.equal(response.status, 200);
    return new URL((await response.json()).url);
  };
  const callback = (url, bad = false) => {
    const params = new URLSearchParams({
      code: url.searchParams.get('nonce') + (bad ? '.bad' : ''),
      state: url.searchParams.get('state'), client_id: 'oaiapp_mock_dashboard',
    });
    return '/oauth/chatgpt?' + params;
  };
  const first = await start();
  assert.equal(first.origin, 'https://auth.openai.com');
  assert.equal(first.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(first.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(first.searchParams.get('scope').includes('chatgpt.tokens.use.direct'));
  assert.match((await get(callback(first, true))).headers.get('location'), /chatgpt-retry/);
  const second = await start();
  assert.equal(second.searchParams.get('ext_agent_host_id'), first.searchParams.get('ext_agent_host_id'));
  assert.match((await get(callback(second))).headers.get('location'), /chatgpt-connected/);
  assert.match((await get(callback(second))).headers.get('location'), /chatgpt-retry/);
  const current = await workspace();
  assert.equal(current.providers[0].status, 'choose-model');
  assert.equal(current.providers[0].accounts[0].label, 'test@example.invalid');
  assert.doesNotMatch(JSON.stringify(current), /simulated-chatgpt|id_token/);
  assert.equal((await start('oaiapp_mock_dashboard')).searchParams.get('client_id'), 'oaiapp_mock_dashboard');
  assert.deepEqual((await (await get('/api/connections/chatgpt/models')).json()).models, [{ id: 'mock-plan-model', label: 'Plan model' }]);
  assert.equal((await mutation('/api/connections/chatgpt/model', { model: 'hidden' })).status, 400);
  assert.equal((await mutation('/api/connections/chatgpt/model', { model: 'mock-plan-model' })).status, 200);
  const queued = await mutation('/api/runs', {
    action: 'chatgpt.text', language: 'fa', values: { task: 'Draft', prompt: 'متن نمونه' },
  });
  assert.equal(queued.status, 202);
  const run = await queued.json();
  assert.equal(run.status, 'approval');
  await mutation('/api/runs/' + run.id + '/approve', {});
  let completed;
  for (let step = 0; step < 30; step += 1) {
    completed = (await workspace()).runs[0];
    if (completed.status !== 'running') break;
    await wait(25);
  }
  assert.equal(completed.result?.text, 'سلام');
  assert.equal((await (await mutation('/api/connections/chatgpt', {}, 'DELETE')).json()).revoked, true);
  assert.equal((await workspace()).providers[0].status, 'disconnected');
});

test('every catalog skill loads with its body and without front matter', async () => {
  const { skills } = await import('../src/skills.mjs');
  const catalog = JSON.parse(await readFile(new URL('../../skills/catalog.json', import.meta.url), 'utf8'));
  assert.equal(skills.length, catalog.groups.flatMap(group => group.skills).length);
  assert.equal(new Set(skills.map(skill => skill.id)).size, skills.length);
  for (const skill of skills) {
    assert.ok(skill.name && skill.nameFa && skill.license && skill.source, skill.id);
    assert.ok(skill.text.length > 100 && !skill.text.startsWith('---'), skill.id);
    assert.ok(skill.text.length < 38_000, skill.id + ' leaves no room for the request');
  }
});
