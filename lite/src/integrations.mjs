import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createReadStream, openAsBlob } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { chatGPTAccess } from './chatgpt-oauth.mjs';
import { accessToken } from './oauth.mjs';

const exec = promisify(execFile);
const bearer = key => ({ Authorization: 'Bearer ' + key });
const json = (headers, data) => ({
  method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
});
const safePart = value => encodeURIComponent(value);
const graph = 'https://graph.instagram.com';
const openai = 'https://api.openai.com/v1';
const anthropic = 'https://api.anthropic.com/v1';
const gemini = 'https://generativelanguage.googleapis.com/v1beta';
const google = 'https://www.googleapis.com';
const youtube = 'https://youtube.googleapis.com';
const hedra = 'https://api.hedra.com/v3';
const eleven = 'https://api.elevenlabs.io/v1';
const claudeEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => [
  'PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'LANG', 'TMPDIR', 'TEMP', 'SystemRoot',
].includes(name)));

export class UpstreamError extends Error {
  constructor(status) {
    const explanation = status === 401 || status === 403 ? 'Check credentials and granted permissions.'
      : status === 429 ? 'Check the provider rate limit or quota.'
        : status === 402 ? 'Check provider billing or credits.' : 'Check the connection and action inputs.';
    super('Provider returned HTTP ' + status + '. ' + explanation);
    this.upstreamStatus = status;
  }
}

async function request(url, options = {}, time = 25_000) {
  const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(time), ...options });
  if (!result.ok) {
    await result.body?.cancel();
    throw new UpstreamError(result.status);
  }
  return result;
}

async function call(url, options, time) {
  return (await request(url, options, time)).json();
}

function sessionUrl(response, expectedDomain) {
  const value = response.headers.get('location');
  const url = value && new URL(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      (url.hostname !== expectedDomain && !url.hostname.endsWith('.googleapis.com'))) {
    throw new Error('The provider did not return a valid upload session.');
  }
  return url.href;
}

export async function check(id, { config, secrets, directory }) {
  const auth = { headers: bearer(config.key) };
  if (id === 'youtube') {
    const result = await call(youtube + '/youtube/v3/channels?part=snippet&mine=true', { headers: bearer(await accessToken(id, secrets)) });
    if (!result.items?.length) throw new Error('The authorized Google account has no accessible YouTube channel.');
    return 'Connected to ' + result.items[0].snippet.title + '.';
  }
  if (id === 'drive') {
    await call(google + '/drive/v3/files?pageSize=1&fields=files(id)', { headers: bearer(await accessToken(id, secrets)) });
  }
  if (id === 'instagram') {
    const account = await call(graph + '/me?fields=user_id,username', auth);
    return 'Connected to @' + account.username + '.';
  }
  if (id === 'telegram') {
    const result = await telegram(config, 'getMe');
    const membership = await telegram(config, 'getChatMember', new URLSearchParams({
      chat_id: config.chatId, user_id: result.result.id,
    }));
    if (membership.result.status !== 'creator' && (membership.result.status !== 'administrator' || !membership.result.can_post_messages)) {
      throw new Error('Give the bot permission to post to the channel.');
    }
  }
  if (id === 'openai') await call(openai + '/models/' + safePart(config.model), auth);
  if (id === 'anthropic') await call(anthropic + '/models/' + safePart(config.model), { headers: anthropicHeaders(config) });
  if (id === 'gemini') await call(gemini + '/models/' + safePart(config.model), { headers: geminiHeaders(config) });
  if (id === 'hedra') await call(hedra + '/models', { headers: keyAuth(config) });
  if (id === 'elevenlabs') await call(eleven + '/voices', { headers: elevenHeaders(config) });
  if (id === 'openverse') await call('https://api.openverse.org/v1/images/?q=plant&page_size=1');
  if (id === 'claude-code') {
    try {
      await exec('claude', ['auth', 'status'], { cwd: directory, env: claudeEnv(), timeout: 5000 });
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('Install Claude Code and make claude available in PATH.');
      throw new Error('Sign in using claude auth login in your terminal.');
    }
  }
  if (id === 'fal') {
    await call('https://api.fal.ai/v1/models?limit=1', { headers: { Authorization: 'Key ' + config.key } });
    return 'Model catalog reachable. Queue permissions are checked when submitting a request.';
  }
  return id === 'claude-code' ? 'Claude Code is signed in.' : 'Connection verified.';
}

const anthropicHeaders = ({ key }) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' });
const geminiHeaders = ({ key }) => ({ 'x-goog-api-key': key });
const keyAuth = config => ({ Authorization: 'Key ' + config.key });
const elevenHeaders = ({ key }) => ({ 'xi-api-key': key });

export async function chatGPTModels(secrets, account) {
  const result = await call(openai + '/models', { headers: bearer(await chatGPTAccess(secrets, account)) });
  return (result.models || []).filter(model => model.visibility === 'list' && typeof model.slug === 'string')
    .map(model => ({ id: model.slug, label: model.display_name || model.slug }));
}

async function chatGPTResponse(config, secrets, content) {
  const response = await request(openai + '/responses', json(bearer(await chatGPTAccess(secrets, config)), {
    model: config.model, input: [{ role: 'user', content }],
    store: false, stream: true, max_output_tokens: 2048,
  }), 120_000);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary;
      while ((boundary = buffer.match(/\r?\n\r?\n/))) {
        const event = buffer.slice(0, boundary.index).split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n');
        buffer = buffer.slice(boundary.index + boundary[0].length);
        if (!event || event === '[DONE]') continue;
        const data = JSON.parse(event);
        if (data.type === 'response.output_text.delta') text += data.delta;
        if (data.type === 'response.completed') return { text, usage: data.response?.usage };
        if (['response.failed', 'response.incomplete', 'error'].includes(data.type)) throw new Error('ChatGPT did not complete the response.');
      }
      if (buffer.length > 2_000_000 || text.length > 150_000) throw new Error('ChatGPT response exceeded the workspace limit.');
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  throw new Error('ChatGPT response ended before completion.');
}

async function textTask(id, values, config, directory, secrets) {
  const language = values.language === 'fa' ? 'Respond in Persian (Farsi).' : 'Use the language of the supplied material unless instructed otherwise.';
  const content = values.task + ' the production material below. Return plain text. ' + language + '\n\n' + values.prompt;
  if (id === 'chatgpt.text') return chatGPTResponse(config, secrets, content);
  if (id === 'openai.text') {
    const res = await call(openai + '/responses', json(bearer(config.key), {
      model: config.model, input: content, max_output_tokens: 2048, store: false,
    }), 120_000);
    return { text: res.output?.flatMap(item => item.content || []).map(item => item.text || '').join(''), usage: res.usage };
  }
  if (id === 'anthropic.text') {
    const res = await call(anthropic + '/messages', json(anthropicHeaders(config), {
      model: config.model, max_tokens: 2048, messages: [{ role: 'user', content }],
    }), 120_000);
    return { text: res.content.map(item => item.text || '').join(''), usage: res.usage };
  }
  if (id === 'gemini.text') {
    const res = await call(gemini + '/models/' + safePart(config.model) + ':generateContent', json(geminiHeaders(config), {
      contents: [{ parts: [{ text: content }] }], generationConfig: { maxOutputTokens: 2048 },
    }), 120_000);
    return { text: res.candidates?.flatMap(item => item.content?.parts || []).map(item => item.text || '').join(''), usage: res.usageMetadata };
  }
  const { stdout } = await exec('claude', ['-p', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--setting-sources', '', '--max-turns', '1', '--', content], {
    cwd: directory, env: claudeEnv(), timeout: 120_000, maxBuffer: 1024 * 1024,
  });
  return { text: stdout };
}

async function telegram(config, method, body) {
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(config.key)) throw new Error('Enter the token from BotFather.');
  return call('https://api.telegram.org/bot' + config.key + '/' + method, { method: 'POST', body }, 120_000);
}

async function reel(values, headers, progress) {
  const account = await call(graph + '/me?fields=user_id', { headers });
  if (!/^\d+$/.test(account.user_id)) throw new Error('Could not determine the Instagram account ID.');
  const owner = graph + '/' + account.user_id;
  const container = await call(owner + '/media', {
    method: 'POST', headers, body: new URLSearchParams({ media_type: 'REELS', video_url: values.url, caption: values.caption }),
  });
  if (!/^\d+$/.test(container.id)) throw new Error('Instagram did not return a media container.');
  progress({ containerId: container.id, message: 'Instagram is processing the video.' });
  for (let attempt = 0; attempt < 18; attempt += 1) {
    const status = await call(graph + '/' + container.id + '?fields=status_code', { headers });
    if (status.status_code === 'FINISHED') {
      return call(owner + '/media_publish', { method: 'POST', headers, body: new URLSearchParams({ creation_id: container.id }) });
    }
    if (['ERROR', 'EXPIRED'].includes(status.status_code)) throw new Error('Instagram could not process the video.');
    await pause(10_000);
  }
  throw new Error('Instagram processing timed out. Check the container on Meta before retrying.');
}

function falPath(model) {
  if (!/^[\w-]+(?:\/[\w-]+){1,7}$/.test(model)) throw new Error('Enter an endpoint path from the fal model page.');
  return model;
}

function modelInput(value) {
  let payload;
  try { payload = JSON.parse(value); } catch { throw new Error('Model input must be valid JSON.'); }
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') throw new Error('Model input must be a JSON object.');
  return payload;
}

export async function perform(id, values, context) {
  const { config, secrets, assetPath, assets, progress, directory, snapshot, saveAudio } = context;
  if (id.endsWith('.text')) return textTask(id, values, config, directory, secrets);
  if (id === 'elevenlabs.voices') {
    const result = await call(eleven + '/voices', { headers: elevenHeaders(config) });
    return result.voices.map(voice => ({ id: voice.voice_id, name: voice.name }));
  }
  if (id === 'elevenlabs.speech') {
    const response = await request(eleven + '/text-to-speech/' + safePart(values.voice), json(elevenHeaders(config), {
      text: values.text, model_id: 'eleven_multilingual_v2',
    }), 120_000);
    return saveAudio(response.body);
  }
  if (id === 'hedra.submit') {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(values.model)) throw new Error('Enter a valid Hedra model ID.');
    return call(hedra + '/models/' + values.model, json(keyAuth(config), { input: modelInput(values.payload) }));
  }
  if (id === 'hedra.result') {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(values.request)) throw new Error('Enter a valid Hedra job ID.');
    return call(hedra + '/jobs/' + values.request, { headers: keyAuth(config) });
  }
  if (id === 'fal.submit' || id === 'fal.result') {
    const model = falPath(values.model);
    const url = 'https://queue.fal.run/' + model;
    const headers = { Authorization: 'Key ' + config.key };
    if (id === 'fal.submit') {
      const result = await call(url, json(headers, modelInput(values.payload)));
      return { requestId: result.request_id, model };
    }
    if (!/^[\w-]{1,128}$/.test(values.request)) throw new Error('Enter a valid request ID.');
    const requestUrl = 'https://queue.fal.run/' + model.split('/').slice(0, 2).join('/') + '/requests/' + values.request;
    const result = await call(requestUrl + '/status', { headers });
    if (result.status === 'COMPLETED') return call(requestUrl, { headers });
    return { status: result.status, queuePosition: result.queue_position };
  }
  if (id === 'openverse.search') {
    const query = new URLSearchParams({ q: values.query, page_size: '12', license_type: 'commercial,modification' });
    const result = await call('https://api.openverse.org/v1/' + values.kind + '/?' + query);
    return result.results.map(item => ({
      title: item.title, creator: item.creator, url: item.foreign_landing_url, license: item.license, attribution: item.attribution,
    }));
  }
  if (id === 'instagram.recent') {
    return call(graph + '/me/media?fields=id,caption,media_type,permalink,timestamp,like_count,comments_count&limit=20', { headers: bearer(config.key) });
  }
  if (id === 'instagram.insights') {
    if (!/^\d+$/.test(values.media)) throw new Error('Enter a numeric media ID.');
    return call(graph + '/' + values.media + '/insights?metric=reach', { headers: bearer(config.key) });
  }
  if (id === 'instagram.reel') return reel(values, bearer(config.key), progress);
  if (id === 'youtube.channel') {
    return call(youtube + '/youtube/v3/channels?part=snippet,statistics&mine=true', { headers: bearer(await accessToken('youtube', secrets)) });
  }
  if (id === 'youtube.upload') {
    const file = assets.find(item => item.id === values.asset);
    const headers = bearer(await accessToken('youtube', secrets));
    const session = await request(youtube + '/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false',
      json({ ...headers, 'X-Upload-Content-Type': file.type, 'X-Upload-Content-Length': String(file.size) }, {
        snippet: { title: values.title, description: values.description },
        status: { privacyStatus: values.visibility },
      }));
    progress({ message: 'Uploading video to YouTube.' });
    return call(sessionUrl(session, 'youtube.googleapis.com'), {
      method: 'PUT', headers: { ...headers, 'Content-Type': file.type, 'Content-Length': String(file.size) },
      body: createReadStream(assetPath(file.id)), duplex: 'half',
    }, 600_000);
  }
  if (id === 'telegram.video') {
    const file = assets.find(item => item.id === values.asset);
    if (file.size > 50_000_000) throw new Error('Choose a video smaller than 50 MB.');
    const form = new FormData();
    form.set('video', await openAsBlob(assetPath(file.id), { type: file.type }), file.name);
    form.set('chat_id', config.chatId);
    form.set('caption', values.caption);
    const result = await telegram(config, 'sendVideo', form);
    return { messageId: result.result.message_id };
  }
  if (id === 'drive.video') {
    const file = assets.find(item => item.id === values.asset);
    const headers = bearer(await accessToken('drive', secrets));
    const session = await request(google + '/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,webViewLink',
      json({ ...headers, 'X-Upload-Content-Type': file.type, 'X-Upload-Content-Length': String(file.size) }, {
        name: file.name, mimeType: file.type,
      }));
    progress({ message: 'Uploading a private backup to Google Drive.' });
    return call(sessionUrl(session, 'www.googleapis.com'), {
      method: 'PUT', headers: { ...headers, 'Content-Type': file.type, 'Content-Length': String(file.size) },
      body: createReadStream(assetPath(file.id)), duplex: 'half',
    }, 600_000);
  }
  if (id === 'drive.snapshot') {
    const header = bearer(await accessToken('drive', secrets));
    const boundary = 'workspace_' + randomUUID();
    const meta = { name: 'creator-workspace-' + new Date().toISOString().slice(0, 10) + '.json', mimeType: 'application/json' };
    const parts = [
      '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(meta),
      '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(snapshot),
      '--' + boundary + '--', '',
    ];
    return call(google + '/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
      method: 'POST', headers: { ...header, 'Content-Type': 'multipart/related; boundary=' + boundary }, body: parts.join('\r\n'),
    });
  }
  throw new Error('Unsupported action.');
}
