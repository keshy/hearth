import { profileKey, profilesIn, readProfile, storedProfile } from './plan.js';
import { appendQuestion, isChatPage } from './chat.js';

async function read(key) {
  const response = await fetch('/_api/data/' + key, { cache: 'no-store' });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error('Hearth could not load the plan (' + response.status + ').');
  return { value: await response.json(), version: response.headers.get('Data-Version') };
}

async function keys() {
  const response = await fetch('/_api/data', { cache: 'no-store' });
  if (!response.ok) throw new Error('Hearth could not list scenarios (' + response.status + ').');
  return (await response.json()).keys;
}

export async function snapshot() {
  const entries = await Promise.all((await keys()).filter(key => key === 'profiles' || key.startsWith('p-'))
    .map(async key => [key, (await read(key)).value]));
  return profilesIn(Object.fromEntries(entries));
}

export async function current(id) {
  const key = profileKey(id);
  const value = (await read(key)).value;
  return value ? readProfile(value, id) : storedProfile({ profiles: (await read('profiles')).value }, id);
}

async function write(key, value, version) {
  const response = await fetch('/_api/data/' + key, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(version ? { 'If-Data-Version': version } : {}) },
    body: JSON.stringify(value),
  });
  if (response.status === 412) return false;
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error || 'Hearth could not save (' + response.status + ').');
  }
  return true;
}

export async function change(id, mutate, fallback) {
  const key = profileKey(id);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { value, version } = await read(key);
    const p = value ? readProfile(value, id) : (await current(id) || readProfile(fallback, id));
    // A worker may have materialized a legacy profile since the first read.
    if (!value && (await read(key)).value) continue;
    mutate(p);
    if (await write(key, p, version)) return p;
  }
  throw new Error('This scenario changed while saving. Try the edit again.');
}

export async function chatHistory(id, cached = {}) {
  const chatKeys = (await keys()).filter(key => isChatPage(id, key)).sort().reverse();
  const entries = await Promise.all(chatKeys.map(async (key, index) => {
    // Older finished pages are stable for this session. Opening chat afresh
    // picks up older history changes from another device.
    const prior = cached[key];
    if (index > 0 && prior && !prior.messages.some(turn => turn.state === 'queued')) return [key, prior];
    return [key, (await read(key)).value];
  }));
  return Object.fromEntries(entries.filter(([, page]) => page?.profile === id));
}

export async function sendQuestion(profile, turn) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = (await keys()).filter(key => isChatPage(profile.id, key)).sort().at(-1);
    const stored = latest ? await read(latest) : {};
    const { key, page } = appendQuestion(profile, stored.value ? { [latest]: stored.value } : {}, turn);
    if (await write(key, page, key === latest ? stored.version : undefined)) return { key, page };
  }
  throw new Error('The conversation changed while sending. Try again.');
}

export async function editChatPage(key, profileId, mutate) {
  if (!isChatPage(profileId, key)) throw new Error('This conversation is unavailable.');
  for (let attempt = 0; attempt < 4; attempt++) {
    const { value, version } = await read(key);
    if (value?.profile !== profileId) throw new Error('This conversation is unavailable.');
    mutate(value);
    if (await write(key, value, version)) return value;
  }
  throw new Error('The conversation changed. Try again.');
}

export async function runningJobs() {
  const response = await fetch('/_api/background', { cache: 'no-store' });
  if (!response.ok) return null;
  return Object.keys((await response.json()).running || {});
}
