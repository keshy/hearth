import { acceptDraft, approvePlan, calendarFile, drawId, isDate, profileKey, putTask, reject, revise, startRun, updateDetails } from './js/plan.js';
import { chatEntries, newQuestion } from './js/chat.js';
import { change, chatHistory, current, editChatPage, runningJobs, sendQuestion, snapshot } from './js/store.js';
import { advisors, board, family, html, personRow, taskForm } from './js/views.js';
import { comparePage, overviewPage, planPage, progressPanel, scenarioHeader, scenarioList } from './js/workspace.js';
import { activeDecision, advancePlanning, answerTiming, syncPlanning } from './js/workflow.js';
import { portalURL } from './lib/data.js';

const view = document.querySelector('#view');
const scenario = document.querySelector('#scenario');
const dialog = document.querySelector('#editor');
const chat = document.querySelector('#advisor-chat');
const notice = document.querySelector('#notice');
const globalTabs = ['scenarios', 'compare'];
const today = () => new Date().toISOString().slice(0, 7);
const scrollBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
let all = [], p, tab, month, editing, saving = false, ready = false;
let interactions = 0, comparedAt = 0;
let pages = {}, jobs = null, historyLimit = 6;
document.querySelector('#portal').href = portalURL;

function status(message = '', error = false) {
  notice.textContent = message;
  notice.classList.toggle('error', error);
  notice.hidden = !message;
  const chatStatus = chat.querySelector('#chat-status');
  if (chat.open && chatStatus) chatStatus.textContent = message;
}

function render() {
  const requested = location.hash.slice(2).split('/')[0];
  tab = requested === 'family' ? 'brief' : requested;
  if (!globalTabs.includes(tab) && !['overview', 'brief', 'plan', 'calendar', 'approved'].includes(tab)) {
    tab = p ? 'overview' : 'scenarios';
  }
  if (!p && !globalTabs.includes(tab)) tab = 'scenarios';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#/' + tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = 'Waypoint · ' + ({ overview: 'Progress', brief: 'Move details', plan: 'Plan', calendar: 'Calendar', approved: 'Approved plan',
    scenarios: 'Scenarios', compare: 'Compare' })[tab];
  scenario.innerHTML = globalTabs.includes(tab) ? '' : scenarioHeader(p, tab, jobs);
  if (tab === 'scenarios') view.innerHTML = scenarioList(all);
  else if (tab === 'compare') view.innerHTML = comparePage(all);
  else if (tab === 'overview') view.innerHTML = overviewPage(p);
  else if (tab === 'brief') view.innerHTML = family(p);
  else view.innerHTML = planPage(p, month, tab);
}

const conversation = () => chatEntries(p, pages);
const chatProfile = () => ({ ...p, messages: conversation().map(entry => entry.turn) });

async function openChat(question = '') {
  if (!p) return;
  if (!chat.open) {
    pages = {};
    historyLimit = 6;
    chat.innerHTML = advisors(chatProfile(), jobs, historyLimit);
    chat.showModal();
  }
  const field = chat.querySelector('#question');
  if (question) field.value = question + '\n';
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
  const id = p.id;
  const opened = interactions;
  try {
    const latest = await chatHistory(id, pages);
    if (!saving && chat.open && p.id === id && interactions === opened) {
      pages = latest;
      updateChat();
    }
  } catch {
    if (chat.open && p.id === id) chat.querySelector('#chat-status').textContent = 'Couldn’t load chat yet. You can still send a question.';
  }
}

function updateChat() {
  if (!chat.open) return;
  const history = chat.querySelector('#board');
  const open = [...history.querySelectorAll('details[open]')].map(item => item.dataset.turn);
  const scroll = history.scrollTop;
  history.innerHTML = board(chatProfile(), jobs, historyLimit);
  const pending = conversation().filter(({ turn }) => turn.state === 'queued').length;
  chat.querySelector('#chat-queue').textContent = pending ? ' · ' + pending + (pending === 1 ? ' open question' : ' open questions') : '';
  history.scrollTop = scroll;
  for (const item of history.querySelectorAll('details')) item.open = open.includes(item.dataset.turn);
}

function useProfile(next) {
  if (p?.id !== next.id) {
    pages = {};
    jobs = null;
  }
  const index = all.findIndex(item => item.id === next.id);
  if (index === -1) all.push(next);
  else all[index] = next;
  p = next;
  localStorage.setItem('waypoint-active', next.id);
}

async function postQuestion(text) {
  const { key, page } = await sendQuestion(p, newQuestion(p, text));
  pages = { ...pages, [key]: page };
  updateChat();
}

async function changeTurn(id, mutate) {
  const entry = conversation().find(item => item.turn.id === id);
  if (!entry) reject('This question is no longer here.');
  const apply = (value) => {
    const item = value.messages.findIndex(turn => turn.id === id);
    if (item < 0) reject('This question is no longer here.');
    mutate(value.messages, item);
  };
  if (entry.key === profileKey(p.id)) await persist(apply, '');
  else pages = { ...pages, [entry.key]: await editChatPage(entry.key, p.id, apply) };
  updateChat();
}

async function persist(mutate, message = 'Saved.') {
  const id = p.id;
  useProfile(await change(id, mutate, p));
  status(message);
}

async function operate(action, form) {
  if (saving) return;
  saving = true;
  interactions++;
  const controls = form ? [...form.querySelectorAll('button:not([disabled])')] : [];
  for (const control of controls) control.disabled = true;
  const formError = form?.querySelector('.form-error');
  if (formError) formError.hidden = true;
  try { await action(); }
  catch (error) {
    if (formError) {
      formError.textContent = error.message;
      formError.hidden = false;
    } else status(error.message, true);
  } finally {
    for (const control of controls) control.disabled = false;
    saving = false;
  }
}

async function submitFamily(form) {
  const values = Object.fromEntries(new FormData(form));
  values.family = [...form.querySelectorAll('.person')].map(entry => ({
    id: entry.dataset.id || drawId(),
    name: entry.querySelector('[name=personName]').value,
    role: entry.querySelector('[name=personRole]').value,
    notes: entry.querySelector('[name=personNotes]').value,
  }));
  for (const field of ['objectives', 'preferences']) values[field] = values[field].split(/\n/);
  const oldDate = p.moveDate;
  await persist(draft => {
    const before = JSON.stringify(draft);
    updateDetails(draft, values);
    if (JSON.stringify(draft) !== before) revise(draft);
    syncPlanning(draft);
  }, 'Details saved.');
  if (oldDate !== p.moveDate && isDate(p.moveDate)) month = p.moveDate.slice(0, 7);
}

function newScenario() {
  dialog.innerHTML = `<form id="scenario-form">
    <h2 id="dialog-title">New relocation scenario</h2>
    <label>Scenario name<input name="name" required maxlength="80" placeholder="For example, Bengaluru in 2028"></label>
    ${p ? `<label class="check"><input name="copy" type="checkbox" checked> Copy family, objectives and preferences from ${html(p.name)}</label>` : ''}
    <p class="form-error" role="alert" hidden></p>
    <div class="actions"><button type="button" data-action="close">Cancel</button><button class="primary">Create scenario</button></div>
  </form>`;
  dialog.showModal();
}

function showTask(task) {
  editing = { id: task?.id };
  dialog.innerHTML = taskForm(p, task);
  dialog.showModal();
}

async function submitTask(form) {
  const fields = Object.fromEntries(new FormData(form));
  const { id } = editing;
  const target = id || drawId();
  const offset = fields.basis === 'offset' && fields.offset !== '' ? Number(fields.offset) : null;
  await persist(draft => {
    const existing = draft.tasks.find(t => t.id === id);
    if (id && !existing) reject('This milestone has been removed.');
    putTask(draft, { id: target, title: fields.title, owner: fields.owner,
      date: fields.basis === 'date' ? fields.date : '', offset, after: fields.after, detail: fields.detail });
    revise(draft);
  }, 'Milestone saved.');
  dialog.close();
}

function runUpdate(button) {
  const note = conversation().find(({ turn }) => turn.id === button.dataset.id)?.turn.scenarioUpdate;
  if (!note) reject('This discussion has no scenario update.');
  if (chat.open) chat.close();
  dialog.innerHTML = `<form id="run-form">
    <h2 id="dialog-title">Bring this into planning</h2>
    <label>What should the advisors account for?<textarea name="note" required maxlength="1000" rows="4">${html(note)}</textarea></label>
    <p class="form-error" role="alert" hidden></p>
    <div class="actions"><button type="button" data-action="close">Cancel</button>
      <button class="primary" type="submit">Continue planning</button></div>
  </form>`;
  dialog.showModal();
}

function download() {
  const blob = new Blob([calendarFile(p)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'waypoint-' + p.id + '.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function openScenario(id) {
  const next = await current(id) || all.find(item => item.id === id);
  if (!next) reject('This scenario no longer exists.');
  useProfile(next);
  month = isDate(p.moveDate) ? p.moveDate.slice(0, 7) : today();
  status();
}

const actions = {
  new: newScenario,
  close: () => dialog.close(),
  chat: () => { void openChat(); },
  'chat-close': () => chat.close(),
  'chat-more': () => { historyLimit += 10; updateChat(); },
  'person-add': () => {
    const people = document.querySelector('#people');
    if (people.children.length >= 20) reject('You can add up to 20 people per scenario.');
    people.insertAdjacentHTML('beforeend', personRow());
    people.lastElementChild.querySelector('input').focus();
  },
  'person-remove': button => button.closest('.person').remove(),
  'scenario-open': async button => {
    await openScenario(button.dataset.id);
    location.hash = '/overview';
    render();
  },
  run: async () => {
    await persist(draft => startRun(draft), 'Full advisor review queued.');
    render();
  },
  'run-update': runUpdate,
  planning: async () => {
    await persist(draft => advancePlanning(draft), 'Planning started.');
    render();
  },
  'discuss-decision': () => {
    const decision = activeDecision(p);
    if (decision) void openChat('Can we talk through this choice? “' + decision.question + '”');
  },
  'discuss-run': () => {
    const decision = p.runs.filter(run => run.kind !== 'workflow').at(-1)?.clarification;
    if (decision) void openChat('Can we talk through this question? “' + decision + '”');
  },
  retry: async button => {
    const m = conversation().find(({ turn }) => turn.id === button.dataset.id)?.turn;
    if (!m || !['failed', 'superseded', 'cancelled'].includes(m.state)) reject('This question can’t be retried.');
    await postQuestion(m.text);
    status('Sent again.');
  },
  'cancel-question': async button => {
    await changeTurn(button.dataset.id, (messages, index) => {
      if (messages[index].state !== 'queued') reject('This question already finished.');
      messages[index] = { ...messages[index], state: 'cancelled', completed: Date.now() };
    });
    status('Question cancelled.');
  },
  forget: async button => {
    if (!confirm('Remove this conversation?')) return;
    await changeTurn(button.dataset.id, (messages, index) => {
      if (messages[index].state === 'queued') reject('Cancel the question first.');
      messages.splice(index, 1);
    });
    status('Conversation removed.');
  },
  reply: button => {
    const message = conversation().find(({ turn }) => turn.id === button.dataset.turn)?.turn;
    const box = document.querySelector('#question');
    box.value = 'Following up on “' + (message?.clarification || '').slice(0, 500) + '”\n';
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  },
  'task-add': () => showTask(),
  'task-edit': button => {
    const task = p.tasks.find(item => item.id === button.dataset.id);
    if (task) showTask(task);
  },
  'plan-jump': button => {
    const section = document.getElementById(button.dataset.target);
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  },
  'timeline-scroll': button => {
    const track = document.querySelector('#timeline-dates');
    if (track) track.scrollBy({
      left: Number(button.dataset.direction) * track.clientWidth * .8,
      behavior: scrollBehavior(),
    });
  },
  'task-remove': async () => {
    if (!confirm('Remove this milestone from the checklist and calendar?')) return;
    await persist(draft => {
      draft.tasks = draft.tasks.filter(t => t.id !== editing.id);
      revise(draft);
    }, 'Milestone removed.');
    dialog.close();
    render();
  },
  remember: async button => {
    const turn = conversation().find(item => item.turn.id === button.dataset.turn)?.turn;
    await persist(draft => {
      const value = turn?.memory?.[Number(button.dataset.index)];
      if (!value) reject('This note is unavailable.');
      if (draft.preferences.includes(value)) return;
      if (draft.preferences.length >= 20) reject('Edit your saved preferences to make room.');
      draft.preferences.push(value);
      revise(draft);
      syncPlanning(draft);
    }, 'Saved to your scenario preferences.');
    updateChat();
    render();
  },
  'apply-draft': async button => {
    await persist(draft => acceptDraft(draft, button.dataset.id), 'Draft applied to the working plan.');
    render();
  },
  approve: async () => {
    await persist(draft => approvePlan(draft), 'Working plan approved.');
    render();
  },
  export: async () => {
    const next = await current(p.id);
    if (next) useProfile(next);
    download();
  },
  'month-today': () => { month = today(); render(); },
  'month-move': () => { month = p.moveDate.slice(0, 7); render(); },
  'month-prev': () => browseMonth(-1),
  'month-next': () => browseMonth(1),
};

function browseMonth(delta) {
  const value = new Date(month + '-01T00:00:00Z');
  value.setUTCMonth(value.getUTCMonth() + delta);
  month = value.toISOString().slice(0, 7);
  render();
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!ready || !button || !Object.hasOwn(actions, button.dataset.action)) return;
  operate(() => actions[button.dataset.action](button), button.closest('form'));
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!['family-form', 'ask', 'scenario-form', 'task-form', 'run-form', 'decision-form'].includes(form.id)) return;
  event.preventDefault();
  operate(async () => {
    if (form.id === 'family-form') {
      await submitFamily(form);
      location.hash = '/overview';
    }
    if (form.id === 'ask') {
      const text = form.elements.question.value;
      await postQuestion(text);
      status('Sent.');
      form.reset();
      updateChat();
      form.elements.question.focus();
      return;
    }
    if (form.id === 'run-form') {
      const note = form.elements.note.value;
      await persist(draft => advancePlanning(draft, note), 'Update sent to the planning team.');
      dialog.close();
      location.hash = '/overview';
    }
    if (form.id === 'decision-form') {
      const { optionId, note, moveDate } = Object.fromEntries(new FormData(form));
      await persist(draft => answerTiming(draft, form.dataset.id, { optionId, note, moveDate }), 'Choice saved.');
      if (moveDate) month = moveDate.slice(0, 7);
    }
    if (form.id === 'task-form') await submitTask(form);
    if (form.id === 'scenario-form') {
      const id = drawId();
      const details = form.elements.copy?.checked && p ?
        { source: p.source, family: p.family, familyNotes: p.familyNotes, schoolTiming: p.schoolTiming,
          objectives: p.objectives, preferences: p.preferences } : {};
      useProfile(await change(id, draft => updateDetails(draft, { ...details, name: form.elements.name.value })));
      month = today();
      dialog.close();
      status('Scenario created.');
      location.hash = '/brief';
    }
    render();
  }, form);
});

document.addEventListener('change', event => {
  const control = event.target;
  if (control.name === 'basis') {
    for (const label of dialog.querySelectorAll('[data-basis]')) label.hidden = label.dataset.basis !== control.value;
  }
  if (control.dataset.task) {
    const done = control.checked;
    operate(async () => {
      try {
        await persist(draft => {
          const task = draft.tasks.find(item => item.id === control.dataset.task);
          if (!task) reject('This milestone has been removed.');
          task.done = done;
        });
      } finally { render(); }
    });
  }
});

window.addEventListener('hashchange', () => {
  if (!ready) return;
  render();
  if (location.hash === '#/advisors') void openChat();
  comparedAt = 0;
  refreshResearch();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshResearch(); });

async function refreshResearch() {
  if (!ready || document.hidden || saving || dialog.open) return;
  if (globalTabs.includes(tab)) {
    if (Date.now() - comparedAt < 15000) return;
    comparedAt = Date.now();
    const started = interactions;
    try {
      const latest = await snapshot();
      if (!globalTabs.includes(tab) || saving || dialog.open || started !== interactions) return;
      if (JSON.stringify(all) === JSON.stringify(latest)) return;
      const scrolled = view.querySelector('.comparison')?.scrollLeft || 0;
      all = latest;
      p = all.find(item => item.id === p?.id) || all[0] || null;
      render();
      const comparison = view.querySelector('.comparison');
      if (comparison) comparison.scrollLeft = scrolled;
    } catch { /* Leave the last comparison visible during a brief outage. */ }
    return;
  }
  await refreshScenario();
}

async function refreshScenario() {
  if (!p) return;
  const id = p.id, started = interactions;
  const route = tab;
  try {
    const [next, latestPages, latestJobs] = await Promise.all([
      current(id),
      chat.open ? chatHistory(id, pages).catch(() => pages) : Promise.resolve(pages),
      runningJobs().then(keys => keys?.filter(key => key.startsWith('w:' + id + ':') ||
        key.startsWith('wp:' + id + ':')).sort() ?? null).catch(() => null),
    ]);
    if (!next || saving || p.id !== id || dialog.open || started !== interactions ||
        route !== tab) return;
    const { messages: previousMessages, ...before } = p;
    const { messages: nextMessages, ...after } = next;
    const open = [...view.querySelectorAll('details[open]')].map(item =>
      item.dataset.turn || item.querySelector('summary')?.textContent);
    useProfile(next);
    const chatChanged = JSON.stringify(previousMessages) !== JSON.stringify(nextMessages) ||
      JSON.stringify(pages) !== JSON.stringify(latestPages);
    const jobsChanged = JSON.stringify(jobs) !== JSON.stringify(latestJobs);
    pages = latestPages;
    jobs = latestJobs;
    if (chatChanged || jobsChanged) updateChat();
    if (route !== 'brief' && JSON.stringify(before) !== JSON.stringify(after)) {
      render();
      for (const item of view.querySelectorAll('details')) {
        item.open = open.includes(item.dataset.turn || item.querySelector('summary')?.textContent);
      }
    } else if (jobsChanged || route === 'brief') {
      const progress = document.querySelector('#scenario-progress');
      const markup = progressPanel(p, route, jobs);
      if (progress && progress.innerHTML !== markup) progress.innerHTML = markup;
    }
  } catch { /* Keep the last saved view during a brief outage. */ }
}

try {
  all = await snapshot();
  p = all.find(item => item.id === localStorage.getItem('waypoint-active')) || all[0] || null;
  month = isDate(p?.moveDate) ? p.moveDate.slice(0, 7) : today();
  ready = true;
  render();
  if (location.hash === '#/advisors') void openChat();
  void refreshResearch();
  setInterval(refreshResearch, 5000);
} catch (error) {
  status(error.message, true);
  view.innerHTML = '<p>Reload Waypoint to try again.</p>';
}
