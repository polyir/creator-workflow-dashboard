const input = (name, label, type = 'text', options) => ({ name, label, type, options });
const asset = input('asset', 'Workspace video', 'asset');
const task = input('task', 'Task', 'select', ['Draft', 'Rewrite', 'Brainstorm', 'Review']);
const prompt = input('prompt', 'Instructions and material', 'textarea');
const ai = { label: 'Run text task', group: 'Production', approval: true, inputs: [task, prompt] };

export const actions = {
  'chatgpt.text': { ...ai, provider: 'chatgpt' },
  'openai.text': { ...ai, provider: 'openai' },
  'anthropic.text': { ...ai, provider: 'anthropic' },
  'gemini.text': { ...ai, provider: 'gemini' },
  'claude-code.text': { ...ai, provider: 'claude-code' },
  'elevenlabs.voices': { provider: 'elevenlabs', label: 'List voices', group: 'Production', inputs: [] },
  'elevenlabs.speech': { provider: 'elevenlabs', label: 'Generate narration', group: 'Production', approval: true, inputs: [
    input('voice', 'Voice ID'), input('text', 'Narration', 'textarea'),
  ] },
  'hedra.submit': { provider: 'hedra', label: 'Queue a Hedra media job', group: 'Production', approval: true, inputs: [
    input('model', 'Model ID'), input('payload', 'Model input (JSON)', 'textarea'),
  ] },
  'hedra.result': { provider: 'hedra', label: 'Check a Hedra job', group: 'Production', inputs: [
    input('request', 'Job ID'),
  ] },
  'fal.submit': { provider: 'fal', label: 'Queue a media generation', group: 'Production', approval: true, inputs: [
    input('model', 'Model path'), input('payload', 'Model input (JSON)', 'textarea'),
  ] },
  'fal.result': { provider: 'fal', label: 'Check a queued media request', group: 'Production', inputs: [
    input('model', 'Model path from submission'), input('request', 'Request ID'),
  ] },
  'instagram.recent': { provider: 'instagram', label: 'List recent posts', group: 'Insights', inputs: [] },
  'instagram.insights': { provider: 'instagram', label: 'Read Reel or feed-post insights', group: 'Insights', inputs: [input('media', 'Instagram media ID')] },
  'instagram.reel': { provider: 'instagram', label: 'Create a Reel', group: 'Publishing', approval: true, schedulable: true, inputs: [
    input('url', 'Public HTTPS video URL', 'url'), input('caption', 'Caption (optional)', 'textarea'),
  ] },
  'youtube.channel': { provider: 'youtube', label: 'Read channel statistics', group: 'Insights', inputs: [] },
  'youtube.upload': { provider: 'youtube', label: 'Upload to YouTube', group: 'Publishing', approval: true, schedulable: true, inputs: [
    asset, input('title', 'Title'), input('description', 'Description (optional)', 'textarea'),
    input('visibility', 'Visibility', 'select', ['private', 'unlisted', 'public']),
  ] },
  'telegram.video': { provider: 'telegram', label: 'Send video to channel', group: 'Publishing', approval: true, schedulable: true, inputs: [
    asset, input('caption', 'Caption (optional)', 'textarea'),
  ] },
  'drive.video': { provider: 'drive', label: 'Back up a video to Drive', group: 'Publishing', approval: true, inputs: [asset] },
  'drive.snapshot': { provider: 'drive', label: 'Back up workspace records', group: 'Publishing', approval: true, inputs: [] },
  'openverse.search': { provider: 'openverse', label: 'Find licensed media', group: 'Sources', inputs: [
    input('kind', 'Media type', 'select', ['images', 'audio']), input('query', 'Search terms'),
  ] },
};

export function validateAction(action, values, assets) {
  if (!values || typeof values !== 'object') throw new Error('Action fields are required.');
  return Object.fromEntries(action.inputs.map(({ name, type, options, label }) => {
    const value = values[name];
    if (typeof value !== 'string' || value.length > 40_000 || (!label.endsWith('(optional)') && !value.trim())) {
      throw new Error('Enter a valid value for ' + label + '.');
    }
    if (options && !options.includes(value)) throw new Error('Choose a listed value for ' + label + '.');
    if (type === 'asset' && !assets.some(item => item.id === value && item.type.startsWith('video/'))) {
      throw new Error('Choose a video from the workspace.');
    }
    if (type === 'url' && (new URL(value).protocol !== 'https:' || new URL(value).username || new URL(value).password)) {
      throw new Error('Use a public HTTPS URL.');
    }
    return [name, value.trim()];
  }));
}
