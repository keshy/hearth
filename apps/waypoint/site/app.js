import { calendarFile, drawId, isDate, latestRun, planIssues, putTask, queue, readProfile, reject, revise, startRun, updateDetails } from './js/plan.js';
import { change, current, snapshot } from './js/store.js';
import { advisors, board, calendar, compare, family, html, personRow, plan, switcher, taskForm } from './js/views.js';
import { portalURL } from './lib/data.js';

const view = document.querySelector('#view');
const scenario = document.querySelector('#scenario');
const dialog = document.querySelector('#editor');
const notice = document.querySelector('#notice');
const tabs = { plan, family, advisors, calendar };
const today = () => new Date().toISOString().slice(0, 7);
let all = [], p, tab, month, editing, saving = false, ready = false;
let interactions = 0, comparedAt = 0;
let discussionDraft = '';
document.querySelector('#portal').href = portalURL;

function status(message = '', error = false) {
  notice.textContent = message;
  notice.classList.toggle('error', error);
  notice.hidden = !message;
}

function render() {
  tab = location.hash.slice(2).split('/')[0];
  if (!Object.hasOwn(tabs, tab) && tab !== 'compare') tab = 'plan';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#/' + tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = 'Waypoint · ' + ({ plan: 'Plan', family: 'Family & goals', advisors: 'Advisor board',
    calendar: 'Calendar & checklist', compare: 'Compare' })[tab];
  scenario.innerHTML = switcher(p, all);
  view.innerHTML = tab === 'compare' ? compare(all) : tabs[tab](p, month);
  if (tab === 'advisors' && discussionDraft) {
    const question = document.querySelector('#question');
    question.value = discussionDraft;
    discussionDraft = '';
    question.focus();
    question.setSelectionRange(question.value.length, question.value.length);
  }
}

function useProfile(next) {
  const index = all.findIndex(item => item.id === next.id);
  if (index === -1) all.push(next);
  else all[index] = next;
  p = next;
  localStorage.setItem('waypoint-active', next.id);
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
  values.autoReview = form.elements.autoReview.checked;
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
    if (JSON.stringify(draft) !== before) revise(draft, Date.now(), true);
  }, 'Family and goals saved.');
  if (oldDate !== p.moveDate && isDate(p.moveDate)) month = p.moveDate.slice(0, 7);
}

function newScenario() {
  dialog.innerHTML = `<form id="scenario-form">
    <h2 id="dialog-title">New relocation scenario</h2>
    <label>Scenario name<input name="name" required maxlength="80" placeholder="For example, Bengaluru in 2028"></label>
    <label class="check"><input name="copy" type="checkbox" checked> Copy family, objectives and preferences from ${html(p.name)}</label>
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
  const note = p.messages.find(m => m.id === button.dataset.id)?.scenarioUpdate;
  if (!note) reject('This discussion has no scenario update.');
  dialog.innerHTML = `<form id="run-form">
    <h2 id="dialog-title">Run scenario with this update</h2>
    <label>What should the next run account for?<textarea name="note" required maxlength="1600" rows="4">${html(note)}</textarea></label>
    <p class="form-error" role="alert" hidden></p>
    <div class="actions"><button type="button" data-action="close">Cancel</button>
      <button class="primary" type="submit">Run scenario</button></div>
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
  'person-add': () => {
    const people = document.querySelector('#people');
    if (people.children.length >= 20) reject('You can add up to 20 people per scenario.');
    people.insertAdjacentHTML('beforeend', personRow());
    people.lastElementChild.querySelector('input').focus();
  },
  'person-remove': button => button.closest('.person').remove(),
  'scenario-open': async button => {
    await openScenario(button.dataset.id);
    location.hash = '/plan';
  },
  run: async () => {
    await persist(draft => startRun(draft), 'Scenario run queued.');
    render();
  },
  'run-update': runUpdate,
  'discuss-run': () => {
    const decision = latestRun(p)?.clarification;
    if (!decision) return;
    discussionDraft = 'From the scenario run: “' + decision + '”\n';
    location.hash = '/advisors';
  },
  retry: async button => {
    await persist(draft => {
      const m = draft.messages.find(item => item.id === button.dataset.id);
      if (!m || !['failed', 'superseded'].includes(m.state)) reject('This conversation is no longer available to retry.');
      queue(draft, m.text);
    }, 'Research queued again.');
    render();
  },
  forget: async button => {
    if (!confirm('Remove this conversation and its advisor reports?')) return;
    await persist(draft => {
      draft.messages = draft.messages.filter(item => item.id !== button.dataset.id || item.state === 'queued');
    }, 'Conversation removed.');
    render();
  },
  reply: button => {
    const message = p.messages.find(m => m.id === button.dataset.turn);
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
    await persist(draft => {
      const turn = draft.messages.find(m => m.id === button.dataset.turn);
      const value = turn?.memory?.[Number(button.dataset.index)];
      if (!value || turn.revision !== draft.revision) reject('This suggestion is no longer current.');
      if (draft.preferences.includes(value)) return;
      if (draft.preferences.length >= 20) reject('Edit your saved preferences to make room.');
      draft.preferences.push(value);
      revise(draft);
      turn.revision = draft.revision;
    }, 'Saved to your scenario preferences.');
    render();
  },
  approve: async () => {
    await persist(draft => {
      const issues = planIssues(draft);
      if (issues.length) reject(issues[0]);
      draft.approvedRevision = draft.revision;
    }, 'Calendar approved.');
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
  if (!['family-form', 'ask', 'scenario-form', 'task-form', 'run-form'].includes(form.id)) return;
  event.preventDefault();
  operate(async () => {
    if (form.id === 'family-form') await submitFamily(form);
    if (form.id === 'ask') {
      const text = form.elements.question.value;
      await persist(draft => queue(draft, text), 'Question queued.');
    }
    if (form.id === 'run-form') {
      await persist(draft => startRun(draft, form.elements.note.value), 'Scenario run queued.');
      dialog.close();
      location.hash = '/plan';
    }
    if (form.id === 'task-form') await submitTask(form);
    if (form.id === 'scenario-form') {
      const id = drawId();
      const details = form.elements.copy.checked ?
        { source: p.source, family: p.family, familyNotes: p.familyNotes, objectives: p.objectives, preferences: p.preferences } : {};
      useProfile(await change(id, draft => updateDetails(draft, { ...details, name: form.elements.name.value })));
      month = today();
      dialog.close();
      status('Scenario created.');
      location.hash = '/family';
    }
    render();
    if (form.id === 'ask') document.querySelector('#question')?.focus();
  }, form);
});

document.addEventListener('change', event => {
  const control = event.target;
  if (control.id === 'scenario-select') {
    operate(async () => { await openScenario(control.value); render(); });
  }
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
  comparedAt = 0;
  refreshResearch();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshResearch(); });

async function refreshResearch() {
  if (!ready || document.hidden || saving || dialog.open) return;
  if (tab === 'compare') {
    if (Date.now() - comparedAt < 15000) return;
    comparedAt = Date.now();
    const started = interactions;
    try {
      const latest = await snapshot();
      if (tab !== 'compare' || saving || dialog.open || started !== interactions) return;
      if (!latest.some(item => item.id === p.id)) latest.push(p);
      if (JSON.stringify(all) === JSON.stringify(latest)) return;
      const scrolled = view.querySelector('.comparison')?.scrollLeft || 0;
      all = latest;
      p = all.find(item => item.id === p.id) || p;
      render();
      view.querySelector('.comparison').scrollLeft = scrolled;
    } catch { /* Leave the last comparison visible during a brief outage. */ }
    return;
  }
  await refreshScenario();
}

async function refreshScenario() {
  if (!['plan', 'calendar', 'advisors'].includes(tab)) return;
  const id = p.id, started = interactions;
  const route = tab;
  try {
    const next = await current(id);
    if (!next || saving || p.id !== id || dialog.open || started !== interactions ||
        route !== tab || JSON.stringify(next) === JSON.stringify(p)) return;
    const open = [...view.querySelectorAll('details[open]')].map(item => item.dataset.turn);
    useProfile(next);
    if (route === 'advisors') {
      const container = document.querySelector('#board');
      container.innerHTML = board(p);
    } else render();
    for (const item of view.querySelectorAll('details')) item.open = open.includes(item.dataset.turn);
  } catch { /* Keep the last saved view during a brief outage. */ }
}

try {
  all = await snapshot();
  p = all.find(item => item.id === localStorage.getItem('waypoint-active')) || all[0] || readProfile({}, drawId());
  if (!all.length) all.push(p);
  month = isDate(p.moveDate) ? p.moveDate.slice(0, 7) : today();
  ready = true;
  render();
  setInterval(refreshResearch, 5000);
} catch (error) {
  status(error.message, true);
  view.innerHTML = '<p>Reload Waypoint to try again.</p>';
}
