import { profileKey, profilesIn, readProfile, storedProfile } from './plan.js';

async function read(key) {
  const response = await fetch('/_api/data/' + key, { cache: 'no-store' });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error('Hearth could not load the plan (' + response.status + ').');
  return { value: await response.json(), version: response.headers.get('Data-Version') };
}

export async function snapshot() {
  const response = await fetch('/_api/data', { cache: 'no-store' });
  if (!response.ok) throw new Error('Hearth could not list scenarios (' + response.status + ').');
  const { keys } = await response.json();
  const entries = await Promise.all(keys.filter(key => key === 'profiles' || key.startsWith('p-'))
    .map(async key => [key, (await read(key)).value]));
  return profilesIn(Object.fromEntries(entries));
}

export async function current(id) {
  const key = profileKey(id);
  const value = (await read(key)).value;
  return value ? readProfile(value, id) : storedProfile({ profiles: (await read('profiles')).value }, id);
}

export async function change(id, mutate, fallback) {
  const key = profileKey(id);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { value, version } = await read(key);
    const p = value ? readProfile(value, id) : (await current(id) || readProfile(fallback, id));
    // A worker may have materialized a legacy profile since the first read.
    if (!value && (await read(key)).value) continue;
    mutate(p);
    const response = await fetch('/_api/data/' + key, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(version ? { 'If-Data-Version': version } : {}) },
      body: JSON.stringify(p),
    });
    if (response.status === 412) continue;
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.error || 'Hearth could not save the plan (' + response.status + ').');
    }
    return p;
  }
  throw new Error('This scenario changed while saving. Try the edit again.');
}
