import http from 'node:http';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { actions, validateAction } from './src/actions.mjs';
import { byId, primaryProviders, providers } from './src/catalog.mjs';
import { chatGPTModels, check, perform, UpstreamError } from './src/integrations.mjs';
import { activeChatGPT, chatGPTAccounts, disconnectChatGPT, finishChatGPT, startChatGPT } from './src/chatgpt-oauth.mjs';
import { finishOAuth, startOAuth } from './src/oauth.mjs';
import { skills } from './src/skills.mjs';
import { baselines, initialState, stages, store } from './src/store.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const directory = resolve(process.env.WORKSPACE_DIR || join(root, '.workspace'));
const isolatedDirectory = join(directory, 'tools');
const assetsDirectory = join(directory, 'assets');
await Promise.all([isolatedDirectory, assetsDirectory].map(path => mkdir(path, { recursive: true, mode: 0o700 })));
const state = store(directory, 'records.json', initialState);
const secrets = store(directory, 'connections.json', {});
const port = Number(process.env.PORT || '4780');
const host = '127.0.0.1';
let origin;
const SAMPLE_LIMIT = 250 * 1024 * 1024;
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/i18n.js': ['i18n.js', 'text/javascript; charset=utf-8'],
  '/license': ['../LICENSE', 'text/plain; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const diagnostics = new Map();

if (state.value.runs.some(run => run.status === 'running')) {
  state.update(data => {
    for (const run of data.runs.filter(row => row.status === 'running')) {
      run.status = 'interrupted';
      run.message = 'Process restarted. Check the provider for an existing result before retrying.';
    }
  });
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function fail(status, message) { throw new HttpError(status, message); }
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function line(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function required(value, label, max) {
  const result = line(value, max);
  if (!result) fail(400, 'Enter ' + label + '.');
  return result;
}
function date(value) {
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(value).toJSON()?.slice(0, 10) !== value) fail(400, 'Enter a valid date.');
  return value;
}
function safeLink(value) {
  const result = line(value, 4000);
  if (!result) return '';
  try {
    const url = new URL(result);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  fail(400, 'Enter a valid HTTP or HTTPS link.');
}
async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail(415, 'Send JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 512 * 1024) fail(413, 'Input is too large.');
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks));
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
    return input;
  } catch { fail(400, 'Send a valid JSON object.'); }
}

function connectionConfig(id) {
  return id === 'chatgpt' ? activeChatGPT(secrets) : secrets.value[id];
}

function status(provider) {
  if (provider.guideOnly) return 'guide';
  const config = connectionConfig(provider.id);
  if (!config) return 'disconnected';
  if (provider.id === 'chatgpt' && !config.model) return 'choose-model';
  if (provider.mode === 'Google OAuth' && !config.token) return 'authorize';
  if (diagnostics.get(provider.id)?.state === 'error') return 'error';
  return diagnostics.get(provider.id)?.state || 'configured';
}

function connectionList() {
  return providers.map(provider => {
    const config = connectionConfig(provider.id) || {};
    return {
      ...provider,
      status: status(provider),
      ...(provider.id === 'chatgpt' ? { accounts: chatGPTAccounts(secrets), model: config.model || '' } : {}),
      diagnostic: diagnostics.get(provider.id)?.message,
      settings: Object.fromEntries((provider.fields || []).filter(field => !field.secret).map(field => [field.name, config[field.name]])),
      saved: (provider.fields || []).filter(field => field.secret && config[field.name]).map(field => field.name),
    };
  });
}

function configure(provider, input) {
  if (provider.guideOnly) fail(409, 'This service currently has a setup guide.');
  const old = secrets.value[provider.id];
  const config = { revision: randomUUID() };
  for (const field of provider.fields) {
    config[field.name] = required(input[field.name] || (field.secret && old?.[field.name]), field.label, 4000);
  }
  if (provider.id === 'gemini') config.model = config.model.replace(/^models\//, '');
  if (provider.id === 'telegram' && !/^(@[A-Za-z0-9_]+|-?\d+)$/.test(config.chatId)) fail(400, 'Enter a channel username or numeric ID.');
  if (provider.mode === 'Google OAuth' && old?.clientId === config.clientId && old.clientSecret === config.clientSecret) config.token = old.token;
  secrets.update(data => { data[provider.id] = config; });
  diagnostics.delete(provider.id);
}

const assetPath = id => join(assetsDirectory, id);
async function saveFile(stream, name, type) {
  const id = randomUUID();
  let size = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, next) {
      size += chunk.length;
      next(size > SAMPLE_LIMIT ? new HttpError(413, 'File exceeds the 250 MiB workspace limit.') : null, chunk);
    },
  });
  try {
    await pipeline(stream, limiter, createWriteStream(assetPath(id), { flags: 'wx', mode: 0o600 }));
    if (!size) fail(400, 'The file is empty.');
    const asset = { id, name, type, size };
    state.update(data => { data.assets.push(asset); });
    return asset;
  } catch (error) {
    await unlink(assetPath(id)).catch(() => {});
    throw error;
  }
}

function cleanInput(collection, input, id) {
  const title = required(input.title, 'a title', 200);
  if (collection === 'sources') return { id, title, url: safeLink(input.url), notes: line(input.notes, 12000) };
  if (collection === 'metrics') {
    if (input.reach === '' || !Number.isSafeInteger(Number(input.reach)) || Number(input.reach) < 0 ||
      !['yes', 'no', ''].includes(input.collab ?? '')) fail(400, 'Enter a nonnegative whole-number reach and a valid collaboration status.');
    return {
      id, title, type: required(input.type, 'a media type', 80).toLowerCase(),
      date: date(required(input.date, 'a date')), reach: Number(input.reach), collab: input.collab || '',
    };
  }
  if (!stages.includes(input.stage)) fail(400, 'Choose a workflow stage.');
  const recordings = Array.isArray(input.recordings) ? input.recordings.slice(0, 30).map(row => ({
    speaker: required(row.speaker, 'the recording speaker', 120), text: line(row.text, 20000),
  })) : [];
  return {
    id, title, stage: input.stage, date: date(input.date), hook: line(input.hook),
    teaser: line(input.teaser), script: line(input.script, 50000), recordings,
  };
}

function safeFailure(error) {
  if (error instanceof UpstreamError) return error.message;
  if (error.name === 'TimeoutError' || error.killed) return 'The request timed out. Verify the provider result before retrying.';
  if (error.code === 'ENOENT') return 'The required local command or file is unavailable.';
  if (error.name === 'TypeError' || error.code) return 'The service could not finish the request. Check the provider and your settings.';
  return error.message;
}

function setRun(id, patch) {
  return state.update(data => {
    const run = data.runs.find(row => row.id === id);
    Object.assign(run, patch);
    return run;
  });
}

function runScheduled() {
  const now = Date.now();
  const due = state.value.runs.filter(run => run.status === 'scheduled' && Date.parse(run.schedule) <= now);
  for (const run of due) {
    const config = connectionConfig(actions[run.action].provider);
    if (now - Date.parse(run.schedule) > 300_000) {
      setRun(run.id, { status: 'failed', message: 'The scheduled time was missed. Create a new request to publish.' });
    } else if (config?.revision !== run.connectionRevision) {
      setRun(run.id, { status: 'failed', message: 'The connection changed after approval. Create a new request.' });
    } else {
      void execute(setRun(run.id, { status: 'running' }), config);
    }
  }
}
setInterval(runScheduled, 5000).unref();

function ready(id) {
  const provider = byId[id];
  const current = status(provider);
  if (['authorize', 'disconnected', 'guide', 'choose-model'].includes(current)) fail(409, 'Connect ' + provider.name + ' to use this action.');
  return connectionConfig(id);
}

async function execute(run, config) {
  const action = actions[run.action];
  const snapshot = state.value;
  try {
    const result = await perform(run.action, run.values, {
      config, secrets, assets: snapshot.assets, assetPath, directory: isolatedDirectory,
      snapshot: { items: snapshot.items, sources: snapshot.sources, metrics: snapshot.metrics },
      progress: patch => setRun(run.id, patch), saveAudio: stream => saveFile(Readable.fromWeb(stream), 'Narration.mp3', 'audio/mpeg'),
    });
    const serialized = JSON.stringify(result);
    const output = serialized && serialized.length <= 180_000 ? result : { text: 'The provider result was empty or too large to store.' };
    setRun(run.id, { status: 'complete', finished: new Date().toISOString(), result: output });
  } catch (error) {
    const message = safeFailure(error);
    if ([401, 403].includes(error.upstreamStatus) && connectionConfig(action.provider)?.revision === config.revision) {
      diagnostics.set(action.provider, { state: 'error', message });
    }
    setRun(run.id, { status: 'failed', finished: new Date().toISOString(), message });
  }
}

async function dispatch(req, res) {
  const url = new URL(req.url, origin);
  if (req.headers.host !== new URL(origin).host || url.origin !== origin) fail(403, 'Use the printed loopback URL.');
  const method = req.method;
  const pathname = url.pathname;
  if (method !== 'GET' && (req.headers.origin !== origin || req.headers['x-workspace-request'] !== '1')) {
    fail(403, 'Open the dashboard before making changes.');
  }
  if (method === 'GET' && pathname === '/oauth/chatgpt') {
    try {
      await finishChatGPT(secrets, url.searchParams);
      diagnostics.delete('chatgpt');
      res.writeHead(303, { Location: '/?oauth=chatgpt-connected#connection-chatgpt' }).end();
    } catch {
      res.writeHead(303, { Location: '/?oauth=chatgpt-retry#connection-chatgpt' }).end();
    }
    return;
  }
  if (method === 'GET' && pathname === '/oauth/google') {
    try {
      const id = await finishOAuth(url.searchParams, secrets);
      diagnostics.delete(id);
      res.writeHead(303, { Location: '/?oauth=connected#connections' }).end();
    } catch {
      res.writeHead(303, { Location: '/?oauth=retry#connections' }).end();
    }
    return;
  }
  if (method === 'GET' && pathname === '/api/workspace') {
    const data = state.value;
    return send(res, 200, { ...data, metrics: baselines(data.metrics), stages, providers: connectionList(), primaryProviders, actions, skills });
  }
  if (method === 'GET' && pathname === '/api/export') {
    const { items, sources, metrics } = state.value;
    res.setHeader('Content-Disposition', 'attachment; filename="workspace-records.json"');
    return send(res, 200, { items, sources, metrics });
  }

  const record = pathname.match(/^\/api\/(items|sources|metrics)(?:\/([\w-]+))?$/);
  if (record && ['POST', 'DELETE'].includes(method)) {
    const [, collection, id] = record;
    if (id && !state.value[collection].some(row => row.id === id)) fail(404, 'Record not found.');
    if (method === 'DELETE') {
      if (!id) fail(400, 'Choose a record.');
      state.update(data => { data[collection] = data[collection].filter(row => row.id !== id); });
      return send(res, 200, { removed: true });
    }
    const entry = cleanInput(collection, await body(req), id || randomUUID());
    state.update(data => {
      const index = data[collection].findIndex(row => row.id === id);
      if (id && index < 0) fail(404, 'Record not found.');
      if (index >= 0) data[collection][index] = entry;
      else data[collection].push(entry);
    });
    return send(res, 200, entry);
  }

  if (method === 'POST' && pathname === '/api/assets') {
    const types = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
    const type = req.headers['content-type'];
    if (!Object.hasOwn(types, type)) fail(415, 'Choose an MP4, MOV or WebM video.');
    if (Number(req.headers['content-length']) > SAMPLE_LIMIT) fail(413, 'File exceeds 250 MiB.');
    const name = line(req.headers['x-file-name'], 120).replace(/[^a-zA-Z0-9._ -]/g, '_') || 'video.' + types[type];
    return send(res, 201, await saveFile(req, name, type));
  }

  const fileMatch = pathname.match(/^\/api\/assets\/([0-9a-f-]{36})$/);
  if (method === 'GET' && fileMatch) {
    const asset = state.value.assets.find(item => item.id === fileMatch[1]);
    if (!asset) fail(404, 'File not found.');
    const location = assetPath(asset.id);
    const metadata = await stat(location);
    res.writeHead(200, {
      'Content-Type': asset.type, 'Content-Length': metadata.size,
      'Content-Disposition': 'attachment; filename="' + asset.name + '"',
    });
    await pipeline(createReadStream(location), res);
    return;
  }

  if (pathname.startsWith('/api/connections/chatgpt')) {
    if (method === 'POST' && pathname === '/api/connections/chatgpt/authorize') {
      const { account } = await body(req);
      try { return send(res, 200, { url: startChatGPT(secrets, origin, line(account, 256)) }); }
      catch (error) { fail(400, error.message); }
    }
    if (method === 'DELETE' && pathname === '/api/connections/chatgpt') {
      const revoked = await disconnectChatGPT(secrets);
      diagnostics.delete('chatgpt');
      return send(res, 200, { revoked });
    }
    const account = activeChatGPT(secrets);
    if (!account) fail(409, 'Sign in with ChatGPT first.');
    if (method === 'GET' && pathname === '/api/connections/chatgpt/models') {
      try { return send(res, 200, { models: await chatGPTModels(secrets, account) }); }
      catch (error) { fail(502, safeFailure(error)); }
    }
    if (method === 'POST' && pathname === '/api/connections/chatgpt/model') {
      const { model } = await body(req);
      let models;
      try { models = await chatGPTModels(secrets, account); } catch (error) { fail(502, safeFailure(error)); }
      if (!models.some(row => row.id === model)) fail(400, 'Choose a model from the ChatGPT account list.');
      if (activeChatGPT(secrets)?.revision !== account.revision) fail(409, 'The ChatGPT account changed.');
      secrets.update(data => {
        Object.assign(data.chatgpt.accounts[account.client], { model, revision: randomUUID() });
      });
      diagnostics.delete('chatgpt');
      return send(res, 200, { model });
    }
    fail(404, 'Not found.');
  }
  if (method === 'POST' && pathname === '/api/connections/claude-code/test') {
    try {
      const message = await check('claude-code', { directory: isolatedDirectory, config: {} });
      if (!secrets.value['claude-code']) configure(byId['claude-code'], {});
      diagnostics.set('claude-code', { state: 'connected', message });
      return send(res, 200, { message });
    } catch (error) { fail(502, safeFailure(error)); }
  }

  const connection = pathname.match(/^\/api\/connections\/([\w-]+)(?:\/(test|authorize))?$/);
  if (connection && Object.hasOwn(byId, connection[1])) {
    const [, id, operation] = connection;
    const provider = byId[id];
    if (method === 'DELETE' && !operation) {
      secrets.update(data => { delete data[id]; });
      diagnostics.delete(id);
      return send(res, 200, { disconnected: true });
    }
    if (method === 'POST' && !operation) {
      configure(provider, await body(req));
      return send(res, 200, { status: status(provider) });
    }
    if (method === 'POST' && operation === 'authorize') {
      const config = secrets.value[id];
      if (provider.mode !== 'Google OAuth' || !config) fail(409, 'Save OAuth credentials first.');
      return send(res, 200, { url: startOAuth(id, config, origin) });
    }
    if (method === 'POST' && operation === 'test') {
      const config = ready(id);
      try {
        const message = await check(id, { config, secrets, directory: isolatedDirectory });
        if (secrets.value[id]?.revision === config.revision) diagnostics.set(id, { state: 'connected', message });
        return send(res, 200, { message });
      } catch (error) {
        const message = safeFailure(error);
        if (secrets.value[id]?.revision === config.revision) diagnostics.set(id, { state: 'error', message });
        fail(502, message);
      }
    }
  }

  if (method === 'POST' && pathname === '/api/runs') {
    const input = await body(req);
    if (!Object.hasOwn(actions, input.action)) fail(400, 'Choose an action.');
    const action = actions[input.action];
    const config = ready(action.provider);
    let values;
    try { values = validateAction(action, input.values, state.value.assets); }
    catch (error) { fail(400, error.message); }
    if (input.action.endsWith('.text')) values.language = input.language === 'fa' ? 'fa' : 'auto';
    let schedule = '';
    if (input.schedule) {
      const time = Date.parse(input.schedule);
      if (!action.schedulable || !Number.isFinite(time) || time <= Date.now()) fail(400, 'Choose a future delivery time.');
      schedule = new Date(time).toISOString();
    }
    const run = {
      id: randomUUID(), schedule, action: input.action, item: state.value.items.some(item => item.id === input.item) ? input.item : '',
      connectionRevision: config.revision, values, started: new Date().toISOString(), status: action.approval ? 'approval' : 'running',
    };
    state.update(data => { data.runs.unshift(run); });
    if (!action.approval) void execute(run, config);
    return send(res, 202, run);
  }

  const decision = pathname.match(/^\/api\/runs\/([0-9a-f-]{36})\/(approve|reject|cancel)$/);
  if (method === 'POST' && decision) {
    const [, id, choice] = decision;
    const run = state.value.runs.find(row => row.id === id);
    if (!run) fail(404, 'Run not found.');
    if (choice === 'cancel') {
      if (run.status !== 'scheduled') fail(409, 'This delivery is no longer scheduled.');
      return send(res, 200, setRun(id, { status: 'cancelled' }));
    }
    if (run.status !== 'approval') fail(409, 'This request has already been decided.');
    if (choice === 'reject') return send(res, 200, setRun(id, { status: 'rejected' }));
    const config = ready(actions[run.action].provider);
    if (config.revision !== run.connectionRevision) fail(409, 'The connection changed. Create a new approval request.');
    if (run.schedule && Date.parse(run.schedule) <= Date.now()) fail(409, 'The requested delivery time has passed.');
    const approved = setRun(id, { status: run.schedule ? 'scheduled' : 'running', approved: new Date().toISOString() });
    if (!run.schedule) void execute(approved, config);
    return send(res, 202, approved);
  }

  if (method === 'GET' && Object.hasOwn(files, pathname)) {
    const [file, mime] = files[pathname];
    const page = await readFile(join(root, 'public', file));
    return res.writeHead(200, { 'Content-Type': mime }).end(page);
  }
  fail(404, 'Not found.');
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try {
    await dispatch(req, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    if (!(error instanceof HttpError)) console.error('Request failed:', error.code || error.name);
    send(res, error.status || 500, { error: error.status ? error.message : 'The workspace request could not be completed.' });
  }
});
server.listen(port, host, () => {
  origin = 'http://' + host + ':' + server.address().port;
  console.log('Creator Workflow Dashboard: ' + origin);
});
