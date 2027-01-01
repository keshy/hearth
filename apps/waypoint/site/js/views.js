import { checklistRun, disciplines, milestoneDate, readyForResearch, timeline } from './plan.js';
import { consultations } from './worker.js';
import { publicSources } from './model.js';

export const html = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const runFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const dateLabel = date => date ? format.format(new Date(date)) : 'Date to decide';
const checked = value => value ? ' checked' : '';
const selected = value => value ? ' selected' : '';
const option = (id, label, active) => `<option value="${html(id)}"${selected(active)}>${html(label)}</option>`;

function reports(entry) {
  return Object.entries(disciplines).filter(([key]) => entry.rounds?.[key]).map(([key, label]) => {
    const note = entry.rounds[key];
    return `<section class="report"><h4>${label}</h4><p class="copy">${html(note.text)}</p>${sources(note.sources)}</section>`;
  }).join('');
}

function discussion(entry, isRun = false) {
  const exchanges = consultations(entry, isRun);
  if (!exchanges.length) return '';
  return `<details data-turn="${html(entry.id)}-exchange"><summary>Advisor discussion</summary>
    ${exchanges.map(({ to, questions }) => `<section class="report">
      ${questions.map(({ from, question }) => `<h4>${html(from)} to ${disciplines[to]}</h4><p class="copy">${html(question)}</p>`).join('')}
      ${entry.responses?.[to] ? `<h4>${disciplines[to]} replies</h4><p class="copy">${html(entry.responses[to].text)}</p>` :
        '<p class="status">Waiting for a reply</p>'}</section>`).join('')}</details>`;
}

function checklistStatus(p) {
  const run = checklistRun(p);
  if (!run?.completed) return p.tasks.length ? 'Existing milestones' : 'Waiting for the first scenario run';
  const date = runFormat.format(new Date(run.completed));
  return 'From the ' + date + ' scenario run' + (run.revision === p.revision ? '' : ' · Plan edited since that run');
}

function researchStatus(entry, isRun = false) {
  const reportCount = Object.keys(entry.rounds || {}).length;
  if (reportCount < 6) return 'Research in progress · ' + reportCount + ' of 6 reports returned';
  return consultations(entry, isRun).some(({ to }) => !entry.responses?.[to]) ?
    'Advisors are discussing their findings' : 'Team is preparing the result';
}

export function runPanel(p) {
  const run = p.runs.filter(item => item.kind !== 'workflow').at(-1);
  const ready = readyForResearch(p);
  const pending = run?.state === 'queued';
  const note = !run ? 'Run this scenario to generate its shared checklist and calendar dates.' :
    pending ? researchStatus(run, true) :
    run.state === 'completed' ? 'Advisor review completed. See the Plan for any draft changes.' :
    run.state === 'needs_input' ? 'The run needs a family decision before it can publish a checklist.' :
    run.state === 'failed' ? 'The run could not publish a checklist. You can try again.' :
    run.state === 'legacy' ? 'Run the scenario to publish a checklist from the research.' :
    'The scenario changed while research was running. Start another run to use the latest details.';
  const notes = run ? reports(run) : '';
  return `<section class="panel scenario-run">
    <div class="section-head"><h2>Scenario run</h2>
      ${ready ? `<button type="button" data-action="run"${pending ? ' disabled' : ''}>
        ${pending ? 'Review in progress…' : 'Run full advisor review'}</button>` :
        '<a class="button" href="#/family">Set route and target year</a>'}</div>
    <p class="status" role="status">${html(note)}</p>
    ${pending && checklistRun(p) ? `<p class="muted">${html(checklistStatus(p))}.</p>` : ''}
    ${run?.text ? `<p class="copy"><strong>Run focus</strong> · ${html(run.text)}</p>` : ''}
    ${run?.answer ? `<p class="copy">${html(run.answer)}</p>` : ''}
    ${run?.clarification ? `<div class="clarification"><strong>Decision for your family</strong>
      <p>${html(run.clarification)}</p>
      <button type="button" data-action="discuss-run">Discuss with advisors</button></div>` : ''}
    ${notes ? `<details data-turn="${html(run.id)}"><summary>Research and sources</summary>${notes}</details>` : ''}
    ${run ? discussion(run, true) : ''}
    ${checklistRun(p) ? '<a href="#/calendar">Open scenario checklist →</a>' : ''}
  </section>`;
}

export function family(p) {
  return `<h1>Scenario brief</h1><form id="family-form" class="overview">
    <section class="panel"><h2>Relocation details</h2>
      <div class="fields">
        <label>Scenario name<input name="name" required maxlength="80" value="${html(p.name)}"></label>
        <label>Target year<input name="year" type="number" min="2000" max="2099" value="${html(p.year)}"></label>
        <label>Moving from<input name="source" maxlength="100" placeholder="City, country" value="${html(p.source)}"></label>
        <label>Considering<input name="destination" maxlength="100" placeholder="City, country" value="${html(p.destination)}"></label>
        <label>Exact move date <span class="muted">(optional)</span><input name="moveDate" type="date" value="${html(p.moveDate)}"></label>
      </div>
      <label>Describe your family and the move<textarea name="familyNotes" rows="5" maxlength="1800" placeholder="Who is moving, what matters to them, and what would make the move work? Use your own words.">${html(p.familyNotes)}</textarea></label>
      <label>Open questions<textarea name="open" maxlength="1200" rows="3">${html(p.open)}</textarea></label>
      <div class="section-head"><h3>People</h3><button type="button" data-action="person-add">Add person</button></div>
      <div id="people">${p.family.map(personRow).join('')}</div>
    </section>
    <section class="panel"><h2>Objectives &amp; preferences</h2>
      <label>Relocation objectives<textarea name="objectives" rows="6" maxlength="6500" placeholder="One per line. For example, move closer to aging parents.">${html(p.objectives.join('\n'))}</textarea></label>
      <label>What advisors should remember<textarea name="preferences" rows="6" maxlength="6500" placeholder="One per line. For example, avoid changing schools midyear.">${html(p.preferences.join('\n'))}</textarea></label>
      <label>School timing you already know<textarea name="schoolTiming" rows="3" maxlength="900" placeholder="Term dates, exams or intake windows">${html(p.schoolTiming)}</textarea></label>
      <label>Work timing you already know<textarea name="workTiming" rows="3" maxlength="900" placeholder="Transfer, leave or start date constraints">${html(p.workTiming)}</textarea></label>
      <p class="muted">People with access to Hearth on your home network can open this app. Advisor requests use Hearth’s AI service. Use roles or initials and keep identity numbers, medical records and account details out of the plan.</p>
      <button class="primary" type="submit">Save brief</button>
      <p class="muted">Research starts when the brief has a starting place, destination, and target year.</p>
    </section></form>`;
}

export function personRow(p = {}) {
  return `<fieldset class="person" data-id="${html(p.id || '')}">
    <legend>Family member</legend>
    <div class="fields">
      <label>Name or initials<input name="personName" maxlength="100" value="${html(p.name)}"></label>
      <label>Relationship or age<input name="personRole" maxlength="100" value="${html(p.role)}"></label>
    </div>
    <label>School, work or care<textarea name="personNotes" rows="2" maxlength="800">${html(p.notes)}</textarea></label>
    <button type="button" data-action="person-remove">Remove person</button>
  </fieldset>`;
}

export function advisors(p) {
  return `<div class="chat-content">
    <header class="section-head chat-head"><div><h2 id="chat-title">Ask advisors</h2><p class="muted">${html(p.name)}</p></div>
      <button type="button" data-action="chat-close">Close</button></header>
    <form id="ask" class="composer">
      <label for="question">Question for the advisors</label>
      <textarea id="question" name="question" maxlength="1600" rows="3" required placeholder="Ask about this move or follow up on a finding."></textarea>
      <p class="form-error" role="alert" hidden></p>
      <div class="section-head"><small class="muted" role="status" id="chat-status"></small><button class="primary">Send to advisors</button></div>
    </form>
    <section id="board" aria-label="Conversations">${board(p)}</section></div>`;
}

function sources(values) {
  const links = publicSources(values);
  return links.length ? `<ul class="sources">${links.map(s => `<li><a href="${html(s.url)}" target="_blank" rel="noopener noreferrer">${html(s.title)}</a></li>`).join('')}</ul>` : '';
}

export function board(p) {
  if (!p.messages.length) return '<div class="panel empty">Ask the advisors a question about this scenario.</div>';
  return [...p.messages].reverse().map(m => {
    if (!m.kind) return `<article class="panel thread"><h3>${html(m.role === 'you' ? 'You' : m.role)}</h3>
      <p class="copy">${html(m.text)}</p>${sources(m.sources)}</article>`;
    const stale = m.revision !== p.revision;
    const notes = reports(m);
    const state = m.state === 'queued' ? researchStatus(m) :
      m.state === 'failed' ? 'The team could not finish this answer.' :
      m.state === 'superseded' ? 'The plan changed while this request was open.' :
      stale ? 'Based on an earlier version of this plan.' : 'Team response ready';
    return `<article class="panel thread">
      <div class="section-head"><h3>You</h3><span class="status">${html(state)}</span></div>
      <p class="copy">${html(m.text)}</p>
      ${notes ? `<details data-turn="${html(m.id)}"><summary>Advisor reports and sources</summary>${notes}</details>` : ''}
      ${discussion(m)}
      ${m.answer ? `<section class="team"><h4>Team recommendation</h4><p class="copy">${html(m.answer)}</p></section>` : ''}
      ${m.clarification ? `<div class="clarification"><strong>Decision for your family</strong><p>${html(m.clarification)}</p>
         <button type="button" data-action="reply" data-turn="${html(m.id)}">Reply to this question</button></div>` : ''}
      ${!stale && m.memory?.length ? `<div class="proposals"><h4>Preferences to remember</h4>
        ${m.memory.map((value, index) => `<div class="proposal"><p>${html(value)}</p>
          ${p.preferences.includes(value) ? '<span class="status">Saved to preferences</span>' :
          `<button type="button" data-action="remember" data-turn="${html(m.id)}" data-index="${index}">Remember this</button>`}
        </div>`).join('')}</div>` : ''}
      ${m.scenarioUpdate ? `<div class="clarification"><strong>Scenario update</strong>
        <p class="copy">${html(m.scenarioUpdate)}</p>
        <button type="button" data-action="run-update" data-id="${html(m.id)}">Bring into planning</button></div>` : ''}
      <div class="actions">
        ${['failed', 'superseded'].includes(m.state) ? `<button type="button" data-action="retry" data-id="${html(m.id)}">Try again</button>` : ''}
        ${m.state !== 'queued' ? `<button type="button" data-action="forget" data-id="${html(m.id)}">Remove conversation</button>` : ''}
      </div>
    </article>`;
  }).join('');
}

export function calendar(p, month) {
  const tasks = timeline(p);
  const first = new Date(month + '-01T00:00:00Z');
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let cells = '<span class="blank"></span>'.repeat(first.getUTCDay());
  for (let day = 1; day <= last; day++) {
    const date = month + '-' + String(day).padStart(2, '0');
    const due = tasks.filter(t => milestoneDate(p, t) === date);
    cells += `<div class="day${due.length || date === p.moveDate ? ' scheduled' : ''}"><span>${day}</span>
      ${date === p.moveDate ? '<b class="day-move">Move day</b>' : ''}
      ${due.map(t => `<button type="button" data-action="task-edit" data-id="${html(t.id)}" title="${html(t.title)}">${html(t.title)}</button>`).join('')}</div>`;
  }
  return `<section class="panel"><div class="section-head">
        <h2>${monthFormat.format(first)}</h2>
        <div class="actions"><button type="button" data-action="month-prev" aria-label="Previous month">←</button>
        <button type="button" data-action="month-next" aria-label="Next month">→</button></div>
      </div><div class="month">${weekdays.map(day => `<span class="weekday">${day}</span>`).join('')}${cells}</div>
      <div class="actions month-jump"><button type="button" data-action="month-today">This month</button>
      ${p.moveDate ? '<button type="button" data-action="month-move">Month of move</button>' : ''}</div></section>`;
}

export function checklist(p) {
  const tasks = timeline(p);
  return `<section class="panel checklist"><div class="section-head"><h2>Shared checklist</h2>
      ${tasks.length ? '<button type="button" data-action="task-add">Add milestone</button>' : ''}</div>
      <p class="status">${html(checklistStatus(p))}.</p>
      ${tasks.length ? tasks.map(t => `<div class="task${t.done ? ' done' : ''}">
        <label><input type="checkbox" data-task="${html(t.id)}"${checked(t.done)}><span><strong>${html(t.title)}</strong>
        <small>${html(t.owner || 'Unassigned')} · ${dateLabel(milestoneDate(p, t))}</small>
        ${t.after ? `<small>After ${html(p.tasks.find(item => item.id === t.after)?.title || 'removed milestone')}</small>` : ''}</span></label>
        <button type="button" data-action="task-edit" data-id="${html(t.id)}" aria-label="Edit ${html(t.title)}">Edit</button>
      </div>`).join('') : '<p>Milestones appear here once you apply a scenario draft.</p>'}
    </section>`;
}

export function taskForm(p, task = {}) {
  return `<form id="task-form">
    <h2 id="dialog-title">${task.id ? 'Edit milestone' : 'Add milestone'}</h2>
    <label>Milestone<input required maxlength="140" name="title" value="${html(task.title)}"></label>
    <label>Owner<input maxlength="100" name="owner" value="${html(task.owner)}" placeholder="A family member or advisor"></label>
    <label>Date basis<select name="basis">${option('date', 'Fixed date', task.offset == null)}${option('offset', 'Relative to move day', task.offset != null)}</select></label>
    <label data-basis="date"${task.offset != null ? ' hidden' : ''}>Date<input name="date" type="date" value="${html(task.date)}"></label>
    <label data-basis="offset"${task.offset == null ? ' hidden' : ''}>Days from move day
      <input name="offset" type="number" min="-3650" max="3650" value="${html(task.offset)}" placeholder="Example: -90 is 90 days before"></label>
    <label>After<select name="after">${option('', 'No dependency', !task.after)}
      ${p.tasks.filter(t => t.id !== task.id).map(t => option(t.id, t.title, task.after === t.id)).join('')}</select></label>
    <label>Notes<textarea name="detail" maxlength="600" rows="3">${html(task.detail)}</textarea></label>
    <p class="form-error" role="alert" hidden></p>
    <div class="actions">
      ${task.id ? '<button type="button" data-action="task-remove">Remove</button>' : ''}
      <button type="button" data-action="close">Cancel</button><button class="primary">Save milestone</button>
    </div>
  </form>`;
}
