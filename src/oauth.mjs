import { createHash, randomBytes } from 'node:crypto';

const scopes = {
  youtube: ['youtube.readonly', 'youtube.upload'],
  drive: ['drive.file'],
};
const encoding = value => new URLSearchParams(value);
const pending = new Map();
const refreshing = new Map();

export function startOAuth(id, config, origin) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const redirect = origin + '/oauth/google';
  for (const [key, flow] of pending) {
    if (flow.expires < Date.now() || flow.id === id) pending.delete(key);
  }
  pending.set(state, { id, verifier, redirect, clientId: config.clientId, revision: config.revision, expires: Date.now() + 600_000 });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = encoding({
    client_id: config.clientId, response_type: 'code', redirect_uri: redirect, state, access_type: 'offline',
    prompt: 'consent', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    scope: scopes[id].map(part => 'https://www.googleapis.com/auth/' + part).join(' '),
  });
  return url.href;
}

async function tokenRequest(fields) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: encoding(fields), redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Google authorization failed. Check the OAuth client, test user and consent, then authorize again.');
  const token = await response.json();
  if (!token.access_token) throw new Error('Google did not return an access token.');
  return { accessToken: token.access_token, refreshToken: token.refresh_token, expires: Date.now() + token.expires_in * 1000 };
}

export async function finishOAuth(params, secrets) {
  const state = params.get('state');
  const flow = pending.get(state);
  pending.delete(state);
  const config = flow && secrets.value[flow.id];
  if (!config || flow.expires < Date.now() || flow.clientId !== config.clientId || flow.revision !== config.revision || !params.get('code') || params.has('error')) {
    throw new Error('Authorization expired, was denied, or the configuration changed. Start again from Connections.');
  }
  const token = await tokenRequest({
    grant_type: 'authorization_code', client_id: config.clientId, client_secret: config.clientSecret, code: params.get('code'),
    redirect_uri: flow.redirect, code_verifier: flow.verifier,
  });
  if (secrets.value[flow.id]?.revision !== config.revision) throw new Error('The connection changed during authorization.');
  secrets.update(data => { data[flow.id].token = token; });
  return flow.id;
}

export async function accessToken(id, secrets) {
  const config = secrets.value[id];
  if (!config?.token) throw new Error('Authorize this account in Connections.');
  if (config.token.expires > Date.now() + 60_000) return config.token.accessToken;
  if (!config.token.refreshToken) throw new Error('Authorization expired. Reconnect this account.');
  if (!refreshing.has(id)) {
    refreshing.set(id, tokenRequest({
      grant_type: 'refresh_token', refresh_token: config.token.refreshToken,
      client_id: config.clientId, client_secret: config.clientSecret,
    }).then(token => {
      if (secrets.value[id]?.revision !== config.revision) throw new Error('The connection changed during authorization.');
      secrets.update(data => {
        data[id].token = { ...token, refreshToken: token.refreshToken || config.token.refreshToken };
      });
      return token.accessToken;
    }).finally(() => refreshing.delete(id)));
  }
  return refreshing.get(id);
}
