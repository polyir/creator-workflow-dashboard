import { readFile } from 'node:fs/promises';

const entries = [
  ['script-review', 'Script and recording review'],
  ['shot-plan', 'Shot planning'],
  ['release-review', 'Release review'],
];

export const skills = await Promise.all(entries.map(async ([id, name]) => {
  const file = await readFile(new URL('../skills/' + id + '/SKILL.md', import.meta.url), 'utf8');
  return { id, name, text: file.split('---\n').at(-1).trim() };
}));
