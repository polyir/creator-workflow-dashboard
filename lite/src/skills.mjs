import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../../skills/' + path, import.meta.url), 'utf8');
const { groups } = JSON.parse(await read('catalog.json'));

export const skills = await Promise.all(groups.flatMap(group => group.skills.map(async skill => ({
  ...skill, group: group.name, groupFa: group.nameFa,
  // Drop only the front matter: skill bodies may contain their own horizontal rules.
  text: (await read(skill.id + '/SKILL.md')).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim(),
}))));
