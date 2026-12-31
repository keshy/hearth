export const disciplines = {
  finance: 'Finance', tax: 'Tax', education: 'Education',
  work: 'Employment', health: 'Health', community: 'Social life',
};

export const profileKey = id => 'p-' + id;
export const validId = id => typeof id === 'string' && /^[a-z0-9-]{1,48}$/.test(id) &&
  !['constructor', 'prototype'].includes(id);
export const list = value => Array.isArray(value) ? value : [];
export const clip = (value, max = 600) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export const drawId = (now = Date.now()) => now.toString(36) + Math.random().toString(36).slice(2, 8);
export const reject = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

export function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function shift(date, days) {
  if (!isDate(date) || !Number.isInteger(days)) return '';
  const result = new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  return isDate(result) ? result : '';
}

export function readProfile(p, id) {
  return {
    name: 'My relocation', source: '', destination: '', year: '', moveDate: '',
    open: '', familyNotes: '', autoReview: false, revision: 0, approvedRevision: null,
    ...p, id,
    family: list(p?.family).map((person, i) => ({ id: 'person-' + i, ...person })),
    objectives: [...list(p?.objectives)],
    preferences: [...list(p?.preferences)],
    tasks: list(p?.tasks).map((task, i) => ({ id: 'task-' + i, ...task })),
    messages: list(p?.messages).filter(Boolean).map((m, i) => m.pending && !m.kind ? {
      ...m, id: 'legacy-' + i, pending: false, kind: 'question', state: 'failed',
      rounds: {}, text: clip(m.text, 1600),
    } : { ...m, ...(m.rounds && { rounds: { ...m.rounds } }),
      ...(m.proposals && { proposals: list(m.proposals).map(item => ({ ...item })) }) }),
  };
}

export function storedProfile(data, id) {
  if (!validId(id)) return null;
  const p = data[profileKey(id)] || (Object.hasOwn(data.profiles || {}, id) ? data.profiles[id] : null);
  return p ? readProfile(p, id) : null;
}

export function profilesIn(data) {
  const ids = new Set(Object.keys(data.profiles || {}));
  for (const key of Object.keys(data)) if (key.startsWith('p-')) ids.add(key.slice(2));
  return [...ids].filter(validId).map(id => storedProfile(data, id)).filter(Boolean);
}

export function milestoneDate(profile, task) {
  return Number.isInteger(task.offset) ? shift(profile.moveDate, task.offset) : (isDate(task.date) ? task.date : '');
}

export function timeline(profile) {
  return [...profile.tasks].sort((a, b) =>
    (milestoneDate(profile, a) || '9999').localeCompare(milestoneDate(profile, b) || '9999') ||
    a.title.localeCompare(b.title));
}

export function planIssues(profile) {
  const issues = [];
  if (!isDate(profile.moveDate)) issues.push('Choose an exact move date.');
  if (!profile.tasks.length) issues.push('Add at least one milestone.');
  for (const task of profile.tasks) {
    const date = milestoneDate(profile, task);
    if (!date || !task.owner) issues.push(task.title + ' needs a date and an owner.');
    if (task.after) {
      const prerequisite = profile.tasks.find(item => item.id === task.after);
      if (!prerequisite) issues.push(task.title + ' references a removed milestone.');
      else if (date && milestoneDate(profile, prerequisite) > date) {
        issues.push(task.title + ' falls before ' + prerequisite.title + '.');
      }
      const visited = new Set([task.id]);
      let link = prerequisite;
      while (link) {
        if (visited.has(link.id)) {
          issues.push(task.title + ' has a circular dependency.');
          break;
        }
        visited.add(link.id);
        link = profile.tasks.find(item => item.id === link.after);
      }
    }
  }
  return issues;
}

export const approved = profile => profile.approvedRevision === profile.revision && !planIssues(profile).length;

export function revise(profile, now = Date.now(), review = true) {
  profile.revision++;
  profile.approvedRevision = null;
  if (review && profile.autoReview && readyForResearch(profile)) {
    for (const message of profile.messages) {
      if (message.kind === 'review' && message.state === 'queued') message.state = 'superseded';
    }
    queue(profile, 'Review the plan after our latest edits. Prioritize changes to dates, owners and dependencies.', 'review', now, true);
  }
}

export const readyForResearch = p => Boolean(p.source && p.destination && p.year);
export function queue(profile, question, kind, now = Date.now(), automatic = false) {
  const text = clip(question, 1600);
  if (!text) reject('Enter a question for the advisors.');
  if (kind === 'review' && !readyForResearch(profile)) reject('Set the starting place, destination and target year first.');
  if (profile.messages.filter(m => m.state === 'queued').length >= 3 ||
      JSON.stringify(profile).length > 54000) {
    if (automatic) return null;
    reject('Wait for pending work or clear finished conversations to make room.');
  }
  const message = { id: drawId(now), role: 'you', kind, state: 'queued',
    text, at: now, revision: profile.revision, rounds: {} };
  profile.messages.push(message);
  return message;
}

export function updateDetails(profile, input) {
  for (const [field, limit] of Object.entries({ name: 80, source: 100, destination: 100,
    open: 1200, familyNotes: 1800 })) {
    if (Object.hasOwn(input, field)) profile[field] = clip(input[field], limit);
  }
  if (!profile.name) reject('Give this scenario a name.');
  if (Object.hasOwn(input, 'year')) {
    const year = String(input.year ?? '');
    if (year && !/^20\d{2}$/.test(year)) reject('Enter a target year from 2000 to 2099.');
    profile.year = year;
  }
  if (Object.hasOwn(input, 'moveDate')) {
    if (input.moveDate && !isDate(input.moveDate)) reject('Enter a valid move date.');
    profile.moveDate = input.moveDate || '';
  }
  if (profile.moveDate && !profile.year) profile.year = profile.moveDate.slice(0, 4);
  if (profile.moveDate && profile.moveDate.slice(0, 4) !== profile.year) {
    reject('The move date must fall within the target year.');
  }
  if (typeof input.autoReview === 'boolean') profile.autoReview = input.autoReview;
  for (const field of ['objectives', 'preferences']) {
    if (Object.hasOwn(input, field)) profile[field] = list(input[field]).slice(0, 20).map(text => clip(text)).filter(Boolean);
  }
  if (Object.hasOwn(input, 'family')) {
    profile.family = list(input.family).slice(0, 20).map((person, i) => ({
      id: validId(person?.id) ? person.id : 'person-' + i,
      name: clip(person?.name, 100), role: clip(person?.role, 100), notes: clip(person?.notes, 800),
    })).filter(p => p.name);
    if (new Set(profile.family.map(p => p.id)).size !== profile.family.length) reject('Family member IDs must be unique.');
  }
}

export function putTask(profile, input) {
  const id = input.id ? input.id : drawId();
  if (!validId(id)) reject('Invalid milestone ID.');
  const index = profile.tasks.findIndex(t => t.id === id);
  if (index < 0 && profile.tasks.length >= 60) reject('Keep up to 60 milestones per scenario.');
  const previous = profile.tasks[index];
  const task = { ...previous, ...input, id };
  const title = clip(task.title, 140);
  if (!title) reject('Give the milestone a title.');
  if (task.offset != null && (!Number.isInteger(task.offset) || Math.abs(task.offset) > 3650)) reject('Enter a whole number of days within 10 years of the move.');
  if (task.date && !isDate(task.date)) reject('Enter a valid milestone date.');
  if (task.after && (task.after === id || !profile.tasks.some(t => t.id === task.after))) reject('Choose another milestone as the dependency.');
  const cleaned = { id, title, owner: clip(task.owner, 100), date: task.offset != null ? '' : task.date || '',
    offset: task.offset ?? null, after: task.after || '', detail: clip(task.detail, 600), done: Boolean(task.done) };
  if (index >= 0) profile.tasks[index] = cleaned;
  else profile.tasks.push(cleaned);
  return cleaned;
}

function icsText(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, '\\$&');
}

function fold(line) {
  let result = '', size = 0;
  for (const char of line) {
    const point = char.codePointAt(0);
    const width = point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
    if (size + width > 75) { result += '\r\n '; size = 1; }
    result += char;
    size += width;
  }
  return result;
}

export function calendarFile(profile, now = new Date()) {
  if (!approved(profile)) reject('Approve the current plan before exporting it.');
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hearth//Waypoint//EN', 'CALSCALE:GREGORIAN'];
  for (const task of [...timeline(profile), { id: 'move-date', title: 'Relocation day', date: profile.moveDate }]) {
    lines.push('BEGIN:VEVENT', 'UID:' + profile.id + '-' + task.id + '@waypoint',
      'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + milestoneDate(profile, task).replace(/-/g, ''),
      'SUMMARY:' + icsText(task.title),
      'DESCRIPTION:' + icsText([task.owner && 'Owner: ' + task.owner, task.detail].filter(Boolean).join('\n')),
      'END:VEVENT');
  }
  return lines.concat('END:VCALENDAR', '').map(fold).join('\r\n');
}
