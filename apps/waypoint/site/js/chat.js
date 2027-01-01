import { clip, drawId, jsonBytes, list, profileKey, reject } from './plan.js';

export const chatPrefix = id => 'c-' + id + '-';
export function isChatPage(id, key) {
  const prefix = chatPrefix(id);
  return key.startsWith(prefix) && /^[a-z0-9]{1,13}$/.test(key.slice(prefix.length));
}

const turnBudget = 64 * 1024;
const pageBudget = 240 * 1024;
const pageTurns = 12;

export function chatPages(id, data) {
  return Object.entries(data).filter(([key, value]) => isChatPage(id, key) && value?.profile === id)
    .sort(([, a], [, b]) => b.created - a.created);
}

export function chatEntries(profile, data) {
  const entries = chatPages(profile.id, data).flatMap(([key, page]) =>
    list(page.messages).map(turn => ({ key, turn })));
  return list(profile.messages).map(turn => ({ key: profileKey(profile.id), turn }))
    .concat(entries).sort((a, b) => (a.turn.at || 0) - (b.turn.at || 0));
}

export function newQuestion(profile, question, now = Date.now()) {
  const text = clip(question, 1600);
  if (!text) reject('Enter a question.');
  return { id: drawId(now), role: 'you', kind: 'question', state: 'queued', text, at: now,
    revision: profile.revision, rounds: {} };
}

// A page has room for replies to its pending questions. If it is occupied,
// start another page, using the turn ID so concurrent writers never overwrite
// each other's new pages.
export function appendQuestion(profile, data, turn) {
  const latest = chatPages(profile.id, data)[0];
  if (latest) {
    const [key, page] = latest;
    const messages = list(page.messages);
    const remainingReplies = messages.filter(m => m.state === 'queued').length;
    if (messages.length < pageTurns && jsonBytes(page) + (remainingReplies + 1) * turnBudget <= pageBudget) {
      return { key, page: { ...page, messages: [...messages, turn] } };
    }
  }
  const stamp = turn.at.toString(36).slice(-8).padStart(8, '0');
  return { key: chatPrefix(profile.id) + stamp + turn.id.slice(-5),
    page: { profile: profile.id, created: turn.at, messages: [turn] } };
}

export function trimChatDetails(turn) {
  if (jsonBytes(turn) <= turnBudget) return;
  // Keep the question and answer, as well as the consultation route. Only
  // unusually large supporting reports need this smaller representation.
  for (const report of Object.values(turn.rounds || {})) {
    report.text = clip(report.text, 240);
    report.sources = [];
    if (report.consult) report.consult.question = clip(report.consult.question, 120);
  }
  for (const response of Object.values(turn.responses || {})) response.text = clip(response.text, 180);
}
