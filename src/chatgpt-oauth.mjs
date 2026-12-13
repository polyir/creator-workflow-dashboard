import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const tokenUrl = issuer + '/api/accounts/oauth/token';
const direct = 'chatgpt.tokens.use.direct';
const pending = new Map();
const refreshes = new Map();
const random = () => randomBytes(32).toString('base64url');
const deadline = () => ({ signal: AbortSignal.timeout(15_000), redirect: 'error' });
const credentials = secrets => secrets.value.chatgpt;
let metadata;

async function discovery() {
  if (metadata) return metadata;
  const response = await fetch(issuer + '/.well-known/openid-configuration', deadline());
  if (!response.ok) throw new Error('OpenAI discovery failed.');
  const info = await response.json();
  if (info.issuer !== issuer) throw new Error('Unexpected OpenAI issuer.');
  for (const field of ['jwks_uri', 'revocation_endpoint']) {
    if (new URL(info[field]).origin !== issuer) throw new Error('Unexpected OpenAI endpoint.');
  }
  metadata = info;
  return info;
}

async function fetchToken(fields) {
  const response = await fetch(tokenUrl, { ...deadline(), method: 'POST', body: new URLSearchParams({ ...fields, resource }) });
  if (!response.ok) throw new Error('ChatGPT authorization expired or was denied. Reconnect the account.');
  const result = await response.json();
  if (!result.access_token || result.token_type?.toLowerCase() !== 'bearer' ||
      !Number.isFinite(result.expires_in) || result.expires_in <= 0) throw new Error('Invalid ChatGPT token response.');
  return result;
}

function getToken(result, old) {
  const scopes = result.scope === undefined ? old?.scopes : result.scope.split(/\s+/);
  if (!scopes?.includes(direct) || !scopes.includes('resource.invoke')) throw new Error('ChatGPT plan usage was not granted.');
  return {
    access: result.access_token,
    refresh: result.refresh_token || old?.refresh,
    id: result.id_token || old?.id,
    expires: Date.now() + result.expires_in * 1000,
    scopes,
  };
}

async function identity(jwt, client, nonce) {
  const [head, body, signature, extra] = String(jwt || '').split('.');
  if (!head || !body || !signature || extra !== undefined) throw new Error('Invalid ChatGPT ID token.');
  const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString());
  const header = decode(head);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Unsupported ChatGPT ID signature.');
  const response = await fetch((await discovery()).jwks_uri, deadline());
  if (!response.ok) throw new Error('Could not retrieve the ChatGPT verification key.');
  const { keys } = await response.json();
  const key = keys.find(key => key.kid === header.kid && key.kty === 'RSA' && (!key.alg || key.alg === 'RS256'));
  if (!key || !verify('RSA-SHA256', Buffer.from(head + '.' + body), createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'))) {
    throw new Error('ChatGPT ID signature verification failed.');
  }
  const claims = decode(body);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const now = Date.now() / 1000;
  if (claims.iss !== issuer || !audience.includes(client) ||
      ((audience.length > 1 || claims.azp) && claims.azp !== client) ||
      !Number.isFinite(claims.exp) || claims.exp <= now || (claims.nbf && claims.nbf > now + 60) ||
      claims.nonce !== nonce || typeof claims.sub !== 'string' || !claims.sub) throw new Error('ChatGPT ID claims did not match sign-in.');
  return { subject: claims.sub, email: claims.email_verified && typeof claims.email === 'string' ? claims.email : '' };
}

export function startChatGPT(secrets, origin, selected) {
  if (!credentials(secrets)) {
    secrets.update(data => { data.chatgpt = { host: 'urn:uuid:' + randomUUID(), active: '', accounts: {} }; });
  }
  const saved = credentials(secrets);
  if (selected && !Object.hasOwn(saved.accounts, selected)) throw new Error('ChatGPT registration not found.');
  const account = saved.accounts[selected];
  const state = random();
  const nonce = random();
  const verifier = random();
  const redirect = origin + '/oauth/chatgpt';
  pending.clear();
  pending.set(state, { nonce, verifier, redirect, client: account?.client, subject: account?.subject, expires: Date.now() + 600_000 });
  const url = new URL(issuer + '/api/accounts/authorize');
  url.search = new URLSearchParams({
    client_id: account?.client || 'dynamic_agent_client',
    ...(!account ? { agent_name_hint: 'Creator Workflow Dashboard' } : {}),
    ...(account?.token?.id ? { id_token_hint: account.token.id } : {}),
    ext_agent_host_id: saved.host, response_type: 'code', redirect_uri: redirect,
    state, nonce, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    resource, scope: 'openid profile email offline_access resource.invoke ' + direct,
  });
  return url.href;
}

export async function finishChatGPT(secrets, query) {
  const state = query.get('state');
  const flow = pending.get(state);
  pending.delete(state);
  const code = query.get('code');
  const issued = query.get('client_id');
  const client = flow?.client || issued;
  if (!flow || !code || query.has('error') || flow.expires < Date.now() ||
      !/^oaiapp_[\w-]+$/.test(client || '') || (flow.client && issued && issued !== flow.client)) {
    throw new Error('ChatGPT sign-in was denied or could not be verified.');
  }
  const result = await fetchToken({ client_id: client, code, code_verifier: flow.verifier, redirect_uri: flow.redirect, grant_type: 'authorization_code' });
  const token = getToken(result);
  const verified = await identity(token.id, client, flow.nonce);
  const existing = credentials(secrets).accounts[client];
  if ((flow.subject && verified.subject !== flow.subject) || (existing && existing.subject !== verified.subject)) {
    throw new Error('The signed-in ChatGPT account did not match the selected account.');
  }
  secrets.update(data => {
    data.chatgpt.accounts[client] = { ...verified, client, token, revision: randomUUID(), model: existing?.model || '' };
    data.chatgpt.active = client;
  });
}

export function chatGPTAccounts(secrets) {
  const saved = credentials(secrets);
  return Object.values(saved?.accounts || {}).map((account, index) => ({
    id: account.client, label: account.email || 'ChatGPT ' + (index + 1), active: account.client === saved.active,
  }));
}

export function activeChatGPT(secrets) {
  const saved = credentials(secrets);
  const account = saved?.accounts[saved.active];
  return account?.token ? account : undefined;
}

export async function chatGPTAccess(secrets, account) {
  const current = credentials(secrets)?.accounts[account.client];
  if (!current?.token || current.revision !== account.revision) throw new Error('ChatGPT account changed. Reconnect it and try again.');
  if (current.token.expires > Date.now() + 60_000) return current.token.access;
  if (!current.token.refresh) throw new Error('ChatGPT authorization expired. Sign in again.');
  if (!refreshes.has(current.client)) {
    const operation = fetchToken({ grant_type: 'refresh_token', client_id: current.client, refresh_token: current.token.refresh })
      .then(result => {
        const token = getToken(result, current.token);
        if (credentials(secrets).accounts[current.client]?.revision !== current.revision) throw new Error('ChatGPT account changed.');
        secrets.update(data => { data.chatgpt.accounts[current.client].token = token; });
        return token.access;
      }).finally(() => refreshes.delete(current.client));
    refreshes.set(current.client, operation);
  }
  return refreshes.get(current.client);
}

export async function disconnectChatGPT(secrets) {
  pending.clear();
  const account = activeChatGPT(secrets);
  if (!account) return true;
  let revoked = false;
  try {
    // Use the latest rotating refresh token when a refresh is in flight.
    await refreshes.get(account.client)?.catch(() => {});
    const token = credentials(secrets).accounts[account.client]?.token?.refresh;
    const endpoint = (await discovery()).revocation_endpoint;
    if (token) {
      const response = await fetch(endpoint, { ...deadline(), method: 'POST', body: new URLSearchParams({
        token, token_type_hint: 'refresh_token', client_id: account.client,
      }) });
      revoked = response.ok;
    }
  } catch {}
  secrets.update(data => {
    const entry = data.chatgpt.accounts[account.client];
    if (entry?.revision !== account.revision) return;
    delete entry.token;
    entry.revision = randomUUID();
    if (data.chatgpt.active === account.client) data.chatgpt.active = '';
  });
  return revoked;
}
