import { guide, locale, setLocale, t } from './i18n.js';
const screen = document.querySelector('#screen');
const editor = document.querySelector('#editor');
const notice = document.querySelector('#notice');
let data;
let timer;
let current = '';

function element(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined));
  return el;
}
const div = (className, ...children) => element('div', { class: className }, ...children);
const p = (text, className) => element('p', { class: className, dir: 'auto' }, text);
const link = (text, url, external = false) => {
  try {
    if (external && !['http:', 'https:'].includes(new URL(url).protocol)) return p(text);
    return element('a', { href: url, target: external ? '_blank' : undefined, rel: external ? 'noopener noreferrer' : undefined }, text);
  } catch { return p(text); }
};
const statusNames = {
  approval: 'Awaiting approval', complete: 'Complete', rejected: 'Declined', guide: 'Setup guide',
  authorize: 'OAuth required', configured: 'Configured', disconnected: 'Disconnected', connected: 'Connected',
  'choose-model': 'Model required', error: 'Check connection', failed: 'Failed', running: 'Running', interrupted: 'Interrupted', scheduled: 'Scheduled', cancelled: 'Cancelled',
};
function status(state) { return element('span', { class: 'status', 'data-state': state }, t(statusNames[state] || state)); }

function say(message) {
  notice.textContent = t(message);
  clearTimeout(timer);
  timer = setTimeout(() => { notice.textContent = ''; }, 5000);
}
function guarded(fn) {
  return async event => {
    const trigger = event.currentTarget;
    if (trigger.tagName === 'BUTTON') trigger.disabled = true;
    const submit = event.submitter;
    if (submit) submit.disabled = true;
    try {
      await fn(event);
    } catch (error) {
      say(error.message);
    } finally {
      if (trigger.tagName === 'BUTTON') trigger.disabled = false;
      if (submit) submit.disabled = false;
    }
  };
}
const button = (label, action, style) => element('button', { type: 'button', class: style, onclick: guarded(action) }, t(label));
const submit = label => element('button', { type: 'submit', class: 'primary' }, t(label));

async function api(url, method = 'GET', values, headers) {
  const mutation = method !== 'GET';
  const options = { method };
  if (mutation) {
    options.headers = { 'x-workspace-request': '1', 'Content-Type': 'application/json', ...headers };
    options.body = headers ? values : JSON.stringify(values || {});
  }
  const response = await fetch(url, options);
  const res = await response.json();
  if (!response.ok) throw new Error(res.error || 'Request failed.');
  return res;
}

function formField(name, label, type = 'text', value = '', options = [], required = false, placeholder = '') {
  const props = { name, required, placeholder: t(placeholder), dir: type === 'select' ? undefined : 'auto' };
  let input;
  if (type === 'textarea') input = element('textarea', props, value);
  else if (type === 'select') {
    input = element('select', props, options.map(option => {
      const [id, text] = Array.isArray(option) ? option : [option, option];
      return element('option', { value: id, selected: id === value }, t(text));
    }));
  } else input = element('input', { ...props, type, value, autocomplete: type === 'password' ? 'new-password' : undefined });
  return element('label', {}, t(label), input);
}
function form(fields, onSubmit, label, additional) {
  return element('form', { class: 'stack', onsubmit: guarded(async event => {
    event.preventDefault();
    await onSubmit(new FormData(event.currentTarget));
  }) }, fields, div('controls', submit(label), additional));
}
function page(title, description = '', action) {
  return div('header', div('', element('h1', {}, t(title)), description ? p(t(description), 'muted') : null), action);
}
function section(title, ...content) { return element('section', {}, element('h2', {}, t(title)), ...content); }
function empty(message) { return div('panel', p(t(message), 'muted')); }

const collectionFields = {
  items: [
    ['title', 'Title'], ['date', 'Target date', 'date'], ['hook', 'Opening hook'], ['teaser', 'End teaser'],
    ['script', 'Production script', 'textarea'],
  ],
  sources: [['title', 'Title'], ['url', 'Source URL', 'url'], ['notes', 'Notes and attribution', 'textarea']],
  metrics: [['title', 'Post title'], ['date', 'Publication date', 'date'], ['type', 'Media type'], ['reach', 'Reach', 'number']],
};

function edit(collection, record = {}) {
  const verb = record.id ? 'Edit' : 'Add';
  const label = { items: 'video', sources: 'source', metrics: 'metric' }[collection];
  const fields = collectionFields[collection].map(([name, title, type]) =>
    formField(name, title, type, record[name] ?? '', [], name === 'title' || (collection === 'metrics')));
  if (collection === 'metrics') fields.push(formField('collab', 'Collaboration', 'select', record.collab ?? '', [['', 'Unknown'], ['yes', 'Yes'], ['no', 'No']]));
  const recordings = div('stack');
  function recording(sheet = {}) {
    const row = div('panel stack', formField('speaker', 'Speaker', 'text', sheet.speaker, [], true),
      formField('speech', 'Recording text', 'textarea', sheet.text));
    row.append(button('Remove recording sheet', () => row.remove(), 'quiet'));
    recordings.append(row);
  }
  if (collection === 'items') {
    fields.splice(2, 0, formField('stage', 'Stage', 'select', record.stage || data.stages[0], data.stages));
    for (const sheet of record.recordings || []) recording(sheet);
    fields.push(element('h3', {}, t('Recording sheets')), recordings, button('Add recording sheet', () => recording()));
  }
  const close = button('Cancel', () => editor.close());
  const controls = [close];
  if (record.id) {
    controls.push(button('Delete ' + label, async () => {
      if (!window.confirm('Delete this ' + label + '?')) return;
      await api('/api/' + collection + '/' + record.id, 'DELETE');
      editor.close();
      await refresh();
    }, 'danger'));
  }
  editor.replaceChildren(element('h2', {}, t(verb + ' ' + label)), form(fields, async input => {
    const values = Object.fromEntries(input);
    if (collection === 'items') {
      values.recordings = input.getAll('speaker').map((speaker, index) => ({ speaker, text: input.getAll('speech')[index] }));
      delete values.speaker;
      delete values.speech;
    }
    await api('/api/' + collection + (record.id ? '/' + record.id : ''), 'POST', values);
    editor.close();
    await refresh();
  }, 'Save ' + label, controls));
  editor.showModal();
}

function showCalendar() {
  const rows = [...data.items].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  return [page('Calendar', 'Plan videos, scripts and recording sheets.', button('Add video', () => edit('items'), 'primary')),
    rows.length ? div('grid', rows.map(item => div('panel stack',
      div('row spread', element('h3', {}, item.title), status(item.stage)),
      p(item.date || t('Date unset'), 'muted'), item.hook ? p(item.hook) : null,
      button('Open video', () => edit('items', item))))) : empty('Add a video to start your calendar.')];
}

function recordingCards(items) {
  const sheets = items.flatMap(item => item.recordings.map(sheet => ({ ...sheet, title: item.title })));
  return sheets.length ? div('grid', sheets.map(sheet => div('panel stack',
    element('h3', {}, sheet.speaker), p(sheet.title, 'muted'), element('pre', {}, sheet.text),
    button('Copy recording text', async () => {
      await navigator.clipboard.writeText(sheet.text);
      say('Recording text copied.');
    })))) : empty('Recording sheets appear here when you add them to a video.');
}

function showToday() {
  const upcoming = data.items.filter(item => item.stage !== 'Published').sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const [next, ...rest] = upcoming;
  return [page('Today', 'See what’s next and what’s waiting for you.'),
    section('Next video', next ? div('panel hero', element('h3', {}, next.title), p(next.date || t('Date unset'), 'muted'),
      next.hook ? p(next.hook) : null, element('ol', { class: 'stage-list' },
        data.stages.map(stage => element('li', { class: stage === next.stage ? 'active' : undefined }, t(stage)))),
      button('Open video', () => edit('items', next))) : empty('No upcoming videos.'),
      rest.length ? div('panel stack', rest.slice(0, 3).map(item => div('row spread', item.title, status(item.stage)))) : null),
    section('Approvals', div('stack', renderRuns(data.runs.filter(run => run.status === 'approval')))),
    section('Recording sheets', recordingCards(upcoming.filter(item => ['Idea', 'Script'].includes(item.stage))))];
}

const localized = (row, key) => locale === 'fa' ? row[key + 'Fa'] : row[key];
const skillGroups = () => Map.groupBy(data.skills, skill => localized(skill, 'group'));

function chooseSkill() {
  return formField('skill', 'Skill', 'select', '', [
    ['', 'None'], ...data.skills.map(skill => [skill.id, localized(skill, 'group') + ' · ' + localized(skill, 'name')]),
  ]);
}

function textAssistant() {
  const ready = data.providers.filter(provider =>
    [...data.primaryProviders, 'gemini'].includes(provider.id) && ['configured', 'connected', 'error'].includes(provider.status));
  const description = p(t('One OpenAI or Anthropic connection is enough for all text tasks.'), 'muted');
  if (!ready.length) return section('Text assistant', div('panel stack', description,
    link(t('Connect OpenAI or Anthropic'), '#connections')));
  const fields = [
    formField('provider', 'Provider', 'select', ready[0].id, ready.map(provider => [provider.id, provider.name]), true),
    formField('task', 'Task', 'select', 'Draft', ['Draft', 'Rewrite', 'Brainstorm', 'Review']),
    formField('prompt', 'Instructions and material', 'textarea', '', [], true),
    chooseSkill(),
    formField('item', 'Related video', 'select', '', [['', 'None'], ...data.items.map(item => [item.id, item.title])]),
  ];
  return section('Text assistant', div('panel stack', description, form(fields, async input => {
    const { provider, item, skill, task, prompt } = Object.fromEntries(input);
    const checklist = data.skills.find(entry => entry.id === skill);
    const instructions = checklist ? checklist.text + '\n\n' + prompt : prompt;
    await api('/api/runs', 'POST', { action: provider + '.text', item, language: locale, values: { task, prompt: instructions } });
    say('Request added to approvals.');
    await pollRuns();
  }, 'Request approval')));
}

function chatGPTControls(provider) {
  const url = '/api/connections/chatgpt';
  async function authorize(account = '') {
    const response = await api(url + '/authorize', 'POST', { account });
    location.assign(response.url);
  }
  const selector = div('stack');
  const active = provider.accounts.find(account => account.active);
  return div('stack',
    active ? p(t('Active account') + ' · ' + active.label) : null,
    div('controls', button('Continue with ChatGPT', () => authorize(), 'primary'),
      active ? button('Choose model', async () => {
        const { models } = await api(url + '/models');
        if (!models.length) throw new Error('No models are available for this ChatGPT workspace.');
        selector.replaceChildren(form([formField('model', 'Working model', 'select', provider.model || models[0].id,
          models.map(model => [model.id, model.label]), true)], async input => {
          await api(url + '/model', 'POST', { model: input.get('model') });
          await refresh('#connection-chatgpt');
          say('Model saved.');
        }, 'Save model'));
      }) : null,
      active ? button('Disconnect', async () => {
        if (!window.confirm(locale === 'fa' ? 'اتصال ChatGPT قطع شود؟' : 'Disconnect ChatGPT?')) return;
        const result = await api(url, 'DELETE');
        await refresh('#connection-chatgpt');
        say(result.revoked ? 'Connection disconnected.' : 'ChatGPT disconnected locally. Check ChatGPT settings to revoke remote access.');
      }) : null),
    provider.model ? p(t('Working model') + ' · ' + provider.model, 'muted') : null,
    selector,
    provider.accounts.length ? form([formField('account', 'Previously authorized accounts', 'select', active?.id || provider.accounts[0].id,
      provider.accounts.map(account => [account.id, account.label]))], input => authorize(input.get('account')), 'Sign in again') : null);
}

function actionCards(group) {
  const entries = Object.entries(data.actions).filter(([id, action]) => action.group === group && !id.endsWith('.text'));
  return div('grid', entries.map(([id, action]) => {
    const provider = data.providers.find(row => row.id === action.provider);
    const ready = ['configured', 'connected', 'error'].includes(provider.status);
    return element('details', { class: 'card' }, element('summary', {}, t(action.label)),
      div('row spread', p(provider.name, 'muted'), status(provider.status)),
      !ready ? link(locale === 'fa' ? 'راه‌اندازی ' + provider.name : 'Set up ' + provider.name, '#connection-' + provider.id)
        : form(action.inputs.map(input => formField(input.name, input.label, input.type === 'asset' ? 'select' : input.type, '',
          input.type === 'asset' ? [['', 'Choose a video'], ...data.assets.filter(row => row.type.startsWith('video/')).map(row => [row.id, row.name])]
            : input.options, !input.label.endsWith('(optional)')))
          .concat(group === 'Production' || group === 'Publishing' ? [formField('item', 'Related video', 'select', '', [
            ['', 'None'], ...data.items.map(item => [item.id, item.title]),
          ])] : []).concat(action.inputs.some(input => input.name === 'prompt') ? [chooseSkill()] : []).concat(action.schedulable ? [formField('schedule', 'Schedule delivery (optional, local time)', 'datetime-local')] : []),
        async input => {
          const values = Object.fromEntries(input);
          const run = await api('/api/runs', 'POST', { action: id, item: values.item, schedule: values.schedule ? new Date(values.schedule).toISOString() : '', values });
          say(run.status === 'approval' ? 'Request added to approvals.' : 'Request started.');
          await pollRuns();
        }, action.approval ? 'Request approval' : 'Run action'));
  }));
}

function renderValue(value) {
  if (value && typeof value === 'object' && value.id && value.type?.startsWith('audio/')) return link(t('Download narration'), '/api/assets/' + value.id);
  if (Array.isArray(value) && value.some(item => item.url && item.license)) {
    return element('ul', {}, value.map(item => element('li', {}, link(item.title || 'Source', item.url, true), p(item.attribution || item.license))));
  }
  return element('pre', {}, value?.text || JSON.stringify(value, null, 2));
}

function renderRuns(runs) {
  if (!runs.length) return empty('No requests here yet.');
  return runs.slice(0, 50).map(run => {
    const action = data.actions[run.action];
    const provider = data.providers.find(entry => entry.id === action.provider);
    const item = data.items.find(row => row.id === run.item);
    return element('div', { class: 'panel stack', 'data-run': run.id }, div('row spread', element('h3', {}, t(action.label)), status(run.status)),
      p([provider.name, item?.title, new Date(run.started).toLocaleString(locale === 'fa' ? 'fa-IR' : undefined)].filter(Boolean).join(' · '), 'muted'),
      run.schedule ? p(t('Delivery time') + ' · ' + new Date(run.schedule).toLocaleString(locale === 'fa' ? 'fa-IR' : undefined), 'muted') : null,
      run.status === 'scheduled' ? button('Cancel delivery', async () => {
        await api('/api/runs/' + run.id + '/cancel', 'POST');
        await pollRuns();
      }) : null,
      run.message ? p(run.message) : null, run.containerId ? p('Container ID ' + run.containerId, 'muted') : null,
      run.status === 'approval' ? [
        renderValue(run.values),
        div('controls', ...['approve', 'reject'].map(choice => button(choice === 'approve' ? (run.schedule ? 'Approve and schedule' : 'Approve and run') : 'Decline', async () => {
          await api('/api/runs/' + run.id + '/' + choice, 'POST');
          if (current === 'today') await refresh();
          else await pollRuns();
        }, choice === 'approve' ? 'primary' : undefined))),
      ] : null,
      run.result !== undefined ? element('details', {}, element('summary', {}, t('Result')), renderValue(run.result),
        run.result?.usage ? renderValue(run.result.usage) : null) : null);
  });
}

function history() {
  return section('Run history', element('div', { class: 'stack', id: 'run-history' }, renderRuns(data.runs)));
}

function assetsPanel() {
  return section('Workspace media', div('panel stack',
    form([element('label', {}, t('Upload a video (up to 250 MiB)'), element('input', {
      type: 'file', name: 'file', required: true, accept: 'video/mp4,video/quicktime,video/webm',
    }))], async input => {
      const file = input.get('file');
      const type = file.type || ({ mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' })[file.name.split('.').at(-1).toLowerCase()];
      if (!type) throw new Error('Choose an MP4, MOV or WebM video.');
      say('Uploading video…');
      await api('/api/assets', 'POST', file, { 'Content-Type': type, 'x-file-name': file.name.replace(/[^a-zA-Z0-9._ -]/g, '_') });
      await refresh();
      say('Video added.');
    }, 'Upload'),
    data.assets.length ? element('ul', {}, data.assets.map(asset => element('li', {},
      link(asset.name, '/api/assets/' + asset.id), ' · ' + (asset.size / 1048576).toFixed(1) + ' MiB'))) : p(t('No media uploaded.'), 'muted')));
}

function showProduction() {
  return [page('Production', 'Manage recordings and submit optional model and media tasks.'),
    section('Recording sheets', recordingCards(data.items)),
    textAssistant(), section('Production tasks', actionCards('Production')),
    section('Skills', div('stack', [...skillGroups()].map(([group, skills]) => div('stack', element('h3', {}, group),
      div('grid', skills.map(skill => element('details', { class: 'card' }, element('summary', {}, localized(skill, 'name')),
        p(localized(skill, 'description'), 'muted'), p(skill.license + ' · ' + skill.source, 'muted'),
        element('pre', {}, skill.text)))))))),
    assetsPanel(), history()];
}
function showPublishing() {
  return [page('Publishing', 'Review the destination and inputs before approving a delivery.'),
    assetsPanel(), section('Delivery and backup', actionCards('Publishing')), history()];
}
function showInsights() {
  return [page('Insights', 'Compare posts with similar posts within 30 days.', button('Add metric', () => edit('metrics'), 'primary')),
    section('Local metrics', data.metrics.length ? div('grid', data.metrics.map(metric => div('panel stack', element('h3', {}, metric.title),
      p([metric.date, metric.type, metric.reach.toLocaleString(locale === 'fa' ? 'fa-IR' : undefined) + (locale === 'fa' ? ' دسترسی' : ' reach')].join(' · '), 'muted'),
      p(metric.ratio === null ? t('Waiting for four nearby posts of the same type.') :
        metric.ratio + (locale === 'fa' ? '× میانه · ' : '× median · ') + t(metric.signal) + ' · ' + metric.peers + (locale === 'fa' ? ' پست' : ' peers')),
      button('Edit metric', () => edit('metrics', metric))))) : empty('Add a post’s date, media type and reach to start a comparison.')),
    section('Connected analytics', actionCards('Insights')), history()];
}
function showSources() {
  return [page('Sources', 'Collect references and track media attribution.', button('Add source', () => edit('sources'), 'primary')),
    section('Saved sources', data.sources.length ? div('grid', data.sources.map(source => div('panel stack',
      element('h3', {}, source.title), source.url ? link(t('Open source'), source.url, true) : null,
      source.notes ? p(source.notes) : null, button('Edit source', () => edit('sources', source))))) : empty('Add a source to your workspace.')),
    section('Media search', actionCards('Sources')), history()];
}

function connectionCard(provider) {
  const id = provider.id;
  const url = '/api/connections/' + id;
  const configured = provider.status !== 'disconnected';
  const details = element('details', { class: 'card', open: location.hash === '#connection-' + id, id: 'connection-' + id },
    element('summary', {}, provider.name), div('stack',
      div('row spread', p(t(provider.mode) + ' · ' + t(provider.feature), 'muted'), status(provider.status)),
      provider.diagnostic ? p(t(provider.diagnostic)) : null,
      element('ol', { class: 'steps' }, guide(provider).map(step => element('li', {},
        element('h3', {}, step.title), p(step.text)))),
      div('controls', provider.console ? link(t('Open provider setup'), provider.console, true) : null,
        link(t('Official documentation'), provider.docs, true)),
      provider.id === 'chatgpt' ? chatGPTControls(provider) : null,
      provider.id === 'claude-code' ? div('controls', element('code', { dir: 'ltr' }, 'claude auth login'),
        button('Copy terminal command', async () => {
          await navigator.clipboard.writeText('claude auth login');
          say('Command copied.');
        }),
        button('Test connection', async () => {
          say((await api(url + '/test', 'POST')).message);
          await refresh('#connection-claude-code');
        }, 'primary')) : null,
      provider.guideOnly || ['chatgpt', 'claude-code'].includes(id) ? null : form(provider.fields.map(field => formField(field.name, field.label, field.secret ? 'password' : 'text',
        provider.settings[field.name] || '', [], !provider.saved.includes(field.name), provider.saved.includes(field.name) ? 'Saved' : '')),
      async input => {
        await api(url, 'POST', Object.fromEntries(input));
        await refresh('#connection-' + id);
        say('Connection settings saved.');
      }, provider.fields.length ? 'Save settings' : 'Enable'),
      configured && !provider.guideOnly && id !== 'chatgpt' ? div('controls',
        provider.mode === 'Google OAuth' ? button('Authorize with Google', async () => {
          const response = await api(url + '/authorize', 'POST');
          location.assign(response.url);
        }, 'primary') : null,
        provider.status !== 'authorize' && id !== 'claude-code' ? button('Test connection', async () => {
          try { say((await api(url + '/test', 'POST')).message); }
          finally { await refresh('#connection-' + id); }
        }) : null,
        button('Disconnect', async () => {
          if (!window.confirm(locale === 'fa' ? 'اتصال از داشبورد حذف شود؟' : 'Remove this connection from the dashboard?')) return;
          await api(url, 'DELETE');
          await refresh('#connection-' + id);
          say('Connection disconnected.');
        })) : null));
  return details;
}

function showConnections() {
  const first = data.primaryProviders.map(id => data.providers.find(provider => provider.id === id));
  const rest = data.providers.filter(provider => !data.primaryProviders.includes(provider.id));
  return [page('Connections', 'Set up only the services your workflow uses.'),
    section('OpenAI and Anthropic', p(t('One OpenAI or Anthropic connection is enough for all text tasks.'), 'muted'),
      div('stack', first.map(connectionCard))),
    [...new Set(rest.map(row => row.group))].map(group => section(group === 'Models' ? 'Other models' : group,
      div('stack', rest.filter(row => row.group === group).map(connectionCard))))];
}

const views = {
  today: showToday, calendar: showCalendar, production: showProduction, publishing: showPublishing,
  insights: showInsights, sources: showSources, connections: showConnections,
};
const languageSelect = document.querySelector('#language');
const navigation = [...document.querySelectorAll('nav a')].map(node => [node, node.textContent]);
function applyLanguage() {
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
  document.title = t('Creator Workflow');
  document.querySelector('.brand').textContent = t('Creator Workflow');
  document.querySelector('.export').textContent = t('Export records');
  document.querySelector('.footer a').textContent = t('Apache-2.0');
  document.querySelector('nav').setAttribute('aria-label', t('Workspace'));
  languageSelect.value = locale;
  for (const [node, name] of navigation) node.textContent = t(name);
}
languageSelect.addEventListener('change', event => {
  const open = document.querySelector('.card[id][open]')?.id;
  setLocale(event.target.value);
  applyLanguage();
  if (editor.open) editor.close();
  if (data) render(open ? '#' + open : undefined);
});
applyLanguage();

function render(hash = location.hash) {
  const view = hash.slice(1);
  current = view.startsWith('connection-') ? 'connections' : Object.hasOwn(views, view) ? view : 'today';
  screen.replaceChildren(...views[current]().flat());
  for (const nav of document.querySelectorAll('nav a')) {
    if (nav.hash === '#' + current) nav.setAttribute('aria-current', 'page');
    else nav.removeAttribute('aria-current');
  }
  if (view.startsWith('connection-')) {
    const target = document.getElementById(view);
    if (target) { target.open = true; target.scrollIntoView({ block: 'start' }); }
  }
}
async function refresh(hash) {
  data = await api('/api/workspace');
  render(hash);
}

async function pollRuns() {
  const previous = JSON.stringify(data.runs);
  data = await api('/api/workspace');
  if (JSON.stringify(data.runs) === previous) return;
  if (current === 'today') render();
  const target = document.querySelector('#run-history');
  if (target) {
    const open = [...target.querySelectorAll('details[open]')].map(el => el.closest('[data-run]')?.dataset.run);
    const rows = renderRuns(data.runs);
    rows.forEach(row => {
      if (open.includes(row.dataset.run) && row.querySelector('details')) row.querySelector('details').open = true;
    });
    target.replaceChildren(...rows);
  }
}

window.addEventListener('hashchange', () => { if (data) render(); });
try {
  await refresh();
  const oauth = new URL(location.href).searchParams.get('oauth');
  if (oauth) {
    const messages = {
      connected: 'Google account authorized.',
      retry: 'Google authorization failed. Check your settings and try again.',
      'chatgpt-connected': 'ChatGPT account authorized. Choose a model.',
      'chatgpt-retry': 'ChatGPT authorization failed. Check plan access and try again.',
    };
    if (Object.hasOwn(messages, oauth)) say(messages[oauth]);
    historyReplace();
  }
  setInterval(() => {
    if (data.runs.some(run => ['running', 'scheduled'].includes(run.status))) pollRuns().catch(error => say(error.message));
  }, 2500);
} catch (error) { screen.replaceChildren(p(error.message)); }

function historyReplace() { window.history.replaceState(null, '', location.pathname + location.hash); }
