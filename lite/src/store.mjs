import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export function store(directory, filename, initial) {
  const file = join(directory, filename);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  let value;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    value = initial;
  }
  return {
    get value() { return value; },
    update(fn) {
      const next = structuredClone(value);
      const result = fn(next);
      const temporary = join(directory, '.' + randomUUID());
      writeFileSync(temporary, JSON.stringify(next, null, 2), { mode: 0o600, flag: 'wx' });
      renameSync(temporary, file);
      value = next;
      return result;
    },
  };
}

export const stages = ['Idea', 'Script', 'Recorded', 'Produced', 'Review', 'Ready', 'Published'];
export const initialState = {
  items: [{
    id: 'example', title: 'How to care for a houseplant', stage: 'Script', date: '', hook: 'How do you tell when a plant needs water?',
    teaser: 'Next time, we’ll look at light.', script: 'Show the plant next to a window. Explain how to check the soil.',
    recordings: [{ speaker: 'Narrator', text: 'Before you grab the watering can, check the top layer of soil.' }],
  }],
  sources: [{ id: 'example-source', title: 'Example production note', url: '', notes: 'Film the plant in consistent natural light.' }],
  metrics: [], runs: [], assets: [],
};

const period = 30 * 86400_000;
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function baselines(rows) {
  return rows.map(row => {
    const comparable = rows.filter(peer => peer.id !== row.id && peer.type === row.type && peer.reach > 0 &&
      Math.abs(Date.parse(peer.date) - Date.parse(row.date)) <= period);
    const sameCollab = comparable.filter(peer => peer.collab === row.collab);
    const canSplit = row.collab !== '' && comparable.filter(peer => peer.collab === 'yes').length >= 4 &&
      comparable.filter(peer => peer.collab === 'no').length >= 4;
    const peers = canSplit ? sameCollab : comparable;
    if (peers.length < 4 || row.reach <= 0) return { ...row, peers: peers.length, ratio: null };
    const logs = peers.map(peer => Math.log10(peer.reach));
    const mid = median(logs);
    const spread = Math.max(Math.log10(1.25), 1.4826 * median(logs.map(value => Math.abs(value - mid))));
    const ratio = row.reach / median(peers.map(peer => peer.reach));
    const delta = Math.log10(row.reach) - mid;
    const signal = ratio >= 2 && delta > 1.5 * spread ? 'Above baseline'
      : ratio <= 0.5 && delta < -1.5 * spread ? 'Below baseline' : 'Within baseline';
    return { ...row, peers: peers.length, signal, ratio: Math.round(ratio * 100) / 100 };
  });
}
