import { approved, approvedPlan, clip, draftChanges, draftRun, milestoneDate, planIssues, readyForResearch, timeline } from './plan.js';
import { activeDecision } from './workflow.js';
import { publicSources } from './model.js';
import { calendar, checklist, html, runPanel } from './views.js';
import { milestoneTimeline } from './milestones.js';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dateLabel = date => date ? dateFormat.format(new Date(date)) : 'Unscheduled';
const route = profile => [profile.source || 'Starting place', profile.destination || 'Destination'].map(html).join(' → ');
const timing = work => work?.window ? dateLabel(work.window.start) + ' – ' + dateLabel(work.window.end) : '';
const nav = (href, label, active) => `<a href="#/${href}"${active ? ' aria-current="page"' : ''}>${label}</a>`;

export function workspaceStatus(p) {
  if (activeDecision(p)) return 'Your choice needed';
  if (draftRun(p)?.revision === p.revision) return 'Draft ready';
  const phase = p.planning?.phase;
  if (['school', 'work', 'reconcile', 'draft'].includes(phase)) return steps[phase].title;
  if (phase === 'failed') return 'Research paused';
  if (approved(p)) return 'Plan approved';
  if (p.tasks.length) return 'Working plan';
  return readyForResearch(p) ? 'Ready to start' : 'Move details needed';
}

const steps = {
  school: { title: 'Checking school dates', number: 1 },
  work: { title: 'Checking work dates', number: 2 },
  reconcile: { title: 'Finding a move window', number: 3 },
  draft: { title: 'Writing the draft plan', number: 4 },
};

export function progressPanel(p, tab, running) {
  const work = p.planning;
  const step = Object.hasOwn(steps, work?.phase) ? steps[work.phase] : null;
  const draft = draftRun(p);
  const review = p.runs.filter(run => run.kind !== 'workflow').at(-1);
  let title, detail = '', action = '';
  if (activeDecision(p)) {
    title = 'Your choice needed';
    if (tab !== 'overview') action = '<a class="button" href="#/overview">Answer</a>';
  } else if (step) {
    const active = running?.some(job => job === ['w', p.id, work.id, work.phase].join(':'));
    title = active || !running ? step.title : 'Next · ' + step.title;
    detail = 'Step ' + step.number + ' of 4' + (!active && running ? ' · Waiting to run' : '');
  } else if (review?.state === 'queued') {
    const active = running?.some(job => job.startsWith('wp:' + p.id + ':' + review.id + ':'));
    title = active || !running ? 'Full review in progress' : 'Full review waiting to run';
    detail = Object.keys(review.rounds || {}).length + ' of 6 advisors checked';
  } else if (draft?.revision === p.revision) {
    title = 'Draft ready';
    if (tab !== 'plan') action = '<a class="button primary" href="#/plan">Review changes</a>';
  } else if (work?.phase === 'failed') {
    title = 'Research paused';
    action = '<button type="button" data-action="planning">Retry</button>';
  } else if (review?.state === 'needs_input' && (!work || review.completed >= (work.updated || 0))) {
    title = 'Advisor has a question';
    action = '<button type="button" data-action="discuss-run">See question</button>';
  } else if (review?.state === 'failed' && (!work || review.completed >= (work.updated || 0))) {
    title = 'Full review paused';
    action = '<button type="button" data-action="run">Retry</button>';
  } else if (!readyForResearch(p)) {
    title = 'Add move details to start';
    if (tab !== 'brief') action = '<a class="button primary" href="#/brief">Add details</a>';
  } else if (draft && work?.phase === 'complete') {
    title = 'Draft needs an update';
    action = '<button type="button" data-action="planning">Refresh draft</button>';
  } else if (approved(p) || p.tasks.length) {
    title = approved(p) ? 'Plan approved' : 'Working plan';
    if (!['plan', 'calendar', 'approved'].includes(tab)) action = '<a class="button" href="#/plan">Open plan</a>';
  } else {
    title = 'Ready to check timing';
    action = '<button type="button" class="primary" data-action="planning">Start planning</button>';
  }
  return `<div class="step-label"><strong>${html(title)}</strong>${detail ? `<small>${html(detail)}</small>` : ''}</div>${action}`;
}

export function scenarioHeader(p, tab, running) {
  return `<header class="workspace-header">
    <div class="section-head"><div><p class="workspace-route">${route(p)} · ${html(p.year || 'Year to decide')}</p>
      <strong class="workspace-name">${html(p.name)}</strong></div>
      <button type="button" data-action="chat">Ask advisors</button></div>
    <nav class="workspace-tabs" aria-label="Scenario workspace">${nav('overview', 'Progress', tab === 'overview')}
      ${nav('plan', 'Plan', ['plan', 'calendar', 'approved'].includes(tab))}${nav('brief', 'Move details', tab === 'brief')}</nav>
    <div id="scenario-progress" class="scenario-progress" role="status">${progressPanel(p, tab, running)}</div>
  </header>`;
}

export function scenarioList(all) {
  return `<div class="section-head page-title"><h1>Relocation scenarios</h1>
    <div class="actions">${all.length > 1 ? '<a class="button" href="#/compare">Compare scenarios</a>' : ''}
    <button type="button" class="primary" data-action="new">New scenario</button></div></div>
    ${all.length ? `<div class="scenario-grid">${all.map(p => `<article class="panel scenario-tile">
      <p class="workspace-route">${route(p)}</p><h2>${html(p.name)}</h2>
      <p class="muted">${html(p.year || 'Year to decide')} · ${html(workspaceStatus(p))}</p>
      ${activeDecision(p) ? `<p>${html(activeDecision(p).question)}</p>` : ''}
      <button type="button" data-action="scenario-open" data-id="${html(p.id)}">Open scenario</button></article>`).join('')}</div>` :
      '<section class="panel"><h2>Start with the move you’re considering</h2><p>Give the advisors a starting place, destination and target year. You can describe your family and what matters in your own words.</p></section>'}`;
}

function evidence(title, note) {
  if (!note) return '';
  const sources = publicSources(note.sources);
  return `<details class="evidence"><summary>${title}</summary>
    <p class="copy">${html(note.text)}</p>
    ${sources.length ? `<ul class="sources">${sources.map(item =>
      `<li><a href="${html(item.url)}" target="_blank" rel="noopener noreferrer">${html(item.title)}</a></li>`).join('')}</ul>` : ''}
    ${note.checked ? `<p class="status">Checked ${dateLabel(note.checked)}</p>` : ''}</details>`;
}

function decisionCard(decision) {
  return `<section class="panel decision-card"><h2>${html(decision.question)}</h2>
    ${decision.why ? `<p>${html(decision.why)}</p>` : ''}
    ${decision.recommendation ? `<p><strong>Advisor recommendation</strong> · ${html(decision.recommendation)}</p>` : ''}
    <form id="decision-form" data-id="${html(decision.id)}">
      ${decision.options.length ? `<fieldset><legend>Choose an option or answer in your own words</legend>
        ${decision.options.map(option => `<label class="choice">
          <input type="radio" name="optionId" value="${html(option.id)}">
          <span><strong>${html(option.label)}</strong>${option.impact ? `<small>${html(option.impact)}</small>` : ''}</span></label>`).join('')}
      </fieldset>` : ''}
      <div class="decision-fields"><label>${decision.options.length ? 'Your answer or notes' : 'Your answer'}
        <textarea name="note" maxlength="1000" rows="2"></textarea></label>
      <details><summary>Set a move date</summary><label>Move date<input type="date" name="moveDate"></label></details></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="actions"><button class="primary">Save choice</button>
        <button type="button" data-action="discuss-decision">Talk it through</button></div>
    </form></section>`;
}

export function overviewPage(p) {
  const work = p.planning;
  const decision = activeDecision(p);
  const answered = (work?.decisions || []).filter(item => item.state === 'answered').slice(-3).reverse();
  return `<h1>Progress</h1>
    ${decision ? decisionCard(decision) : ''}
    ${work?.phase === 'failed' && work.failure ? `<p class="muted">${html(work.failure)}</p>` : ''}
    <section class="panel">
      <h2>Move timing</h2>
      <p>${p.moveDate ? 'Family target · ' + dateLabel(p.moveDate) : 'Target year · ' + html(p.year || 'To decide')}</p>
      ${timing(work) ? `<p>Working window · ${html(timing(work))}</p>` : ''}
      ${p.objectives.length ? `<details><summary>Family goals</summary><ul>${p.objectives.map(item => `<li>${html(item)}</li>`).join('')}</ul></details>` : ''}
    </section>${work?.school || work?.work || answered.length ? `<details class="panel history"><summary>Research notes</summary>
      ${work?.conclusion ? `<p class="copy">${html(work.conclusion)}</p>` : ''}
      ${work?.school?.question ? `<div class="exchange"><strong>Education → Employment</strong><p>${html(work.school.question)}</p>
        ${work.work?.reply ? `<strong>Employment replies</strong><p class="copy">${html(work.work.reply)}</p>` : ''}</div>` : ''}
      ${evidence('School dates and sources', work?.school)}${evidence('Work dates and sources', work?.work)}
      ${answered.length ? `<h3>Decisions made</h3>${answered.map(item =>
        `<p>${html(item.question)} <strong>${html([item.option, item.answer].filter(Boolean).join(' · '))}</strong></p>`).join('')}` : ''}
    </details>` : ''}
    <details class="full-review"><summary>More research</summary>${runPanel(p)}</details>`;
}

function draftPreview(p, draft) {
  const fresh = draft.revision === p.revision;
  const changes = draftChanges(p, draft);
  const taskTitle = id => p.tasks.find(task => task.id === id)?.title ||
    draft.checklist.find(task => task.id === id)?.title || 'None';
  const describeChange = (before, after) => {
    const labels = [];
    if (before.title !== after.title) labels.push('Renamed from ' + before.title);
    if (before.owner !== after.owner) labels.push('Owner: ' + (before.owner || 'Unassigned') + ' → ' + after.owner);
    const earlier = milestoneDate(p, before), later = milestoneDate(p, after);
    if (earlier !== later) labels.push('Date: ' + dateLabel(earlier) + ' → ' + dateLabel(later));
    else if (before.offset !== after.offset) labels.push('Date basis changed');
    if ((before.after || '') !== (after.after || '')) labels.push('Prerequisite: ' + taskTitle(before.after) + ' → ' + taskTitle(after.after));
    if ((before.detail || '') !== (after.detail || '')) labels.push(after.detail || 'Notes removed');
    return labels.map(label => `<small>${html(label)}</small>`).join('<br>');
  };
  const listItems = (items, text) => items.length ?
    `<div><h3>${text} <small>${items.length}</small></h3><ul>${items.map(task =>
      `<li><strong>${html(task.title)}</strong> · ${html(task.owner)} · ${dateLabel(milestoneDate(p, task))}</li>`).join('')}</ul></div>` : '';
  return `<section class="panel draft-preview" id="plan-draft" tabindex="-1"><div class="section-head"><h2>Review changes</h2>
    <span class="status">${fresh ? 'Ready for review' : 'Out of date'}</span></div>
    ${draft.answer ? `<details><summary>Why these changes?</summary><p>${html(draft.answer)}</p></details>` : ''}
    ${fresh ? `<div class="plan-diff">${listItems(changes.added, 'Added')}
    ${changes.changed.length ? `<div><h3>Updated <small>${changes.changed.length}</small></h3><ul>
      ${changes.changed.map(({ before, after }) => `<li><strong>${html(after.title)}</strong><br>
        ${describeChange(before, after)}</li>`).join('')}</ul></div>` : ''}
    ${listItems(changes.removed, 'Removed')}
    </div>${!changes.added.length && !changes.changed.length && !changes.removed.length ? '<p>The run confirmed the existing milestones.</p>' : ''}
    <button class="primary" type="button" data-action="apply-draft" data-id="${html(draft.id)}">Apply to working plan</button>` :
    '<p>The brief or plan changed while this draft was open.</p><a href="#/overview">Return to scenario overview →</a>'}
    </section>`;
}

export function planPage(p, month, mode) {
  const previous = approvedPlan(p);
  const draft = draftRun(p);
  const issues = planIssues(p);
  if (activeDecision(p)) issues.unshift('Resolve the open family decision.');
  const heading = `<div class="section-head page-title"><h1>Relocation plan</h1>
    <nav class="view-switch" aria-label="Plan view">${nav('plan', 'Timeline', mode === 'plan')}${nav('calendar', 'Calendar', mode === 'calendar')}
      ${previous ? nav('approved', 'Approved version', mode === 'approved') : ''}</nav></div>`;
  if (mode === 'approved' && previous) {
    const version = { ...p, ...previous };
    return heading + `<section class="panel"><div class="section-head"><h2>Approved version</h2>
      <button type="button" data-action="export">Export approved calendar (.ics)</button></div>
      <p>Move day · ${dateLabel(previous.moveDate)}${previous.at ? ' · Approved ' + dateLabel(previous.at) : ''}</p>
      <ul class="work-list">${timeline(version).map(task => `<li><strong>${html(task.title)}</strong>
        <span>${html(task.owner)} · ${dateLabel(milestoneDate(version, task))}</span></li>`).join('')}</ul></section>`;
  }
  const approval = `<section class="panel approval"><h2>Approval &amp; export</h2>
      ${previous ? `<p>Approved plan · ${dateLabel(previous.moveDate)}${previous.at ? ' · Approved ' + dateLabel(previous.at) : ''}</p>
        <button type="button" data-action="export">Export approved calendar (.ics)</button>` :
        '<p>Approve the working plan to export its dates.</p>'}
      ${!approved(p) && issues.length && p.tasks.length ? `<ul class="issues">${issues.map(issue => `<li>${html(issue)}</li>`).join('')}</ul>` : ''}
      ${p.tasks.length && !approved(p) && !issues.length ? '<button type="button" class="primary" data-action="approve">Approve working plan</button>' : ''}
    </section>`;
  if (mode === 'calendar') {
    return heading + `${draft ? draftPreview(p, draft) : ''}
      <div class="plan-layout">${calendar(p, month)}${approval}</div>`;
  }
  return heading + `<div class="plan-stack">${milestoneTimeline(p, draft)}${checklist(p)}
    ${draft ? draftPreview(p, draft) : ''}${approval}</div>`;
}

export function comparePage(all) {
  const rows = [
    ['Route', route],
    ['Timing', p => p.moveDate ? dateLabel(p.moveDate) : html(timing(p.planning) || p.year || 'Undecided')],
    ['Status', p => html(workspaceStatus(p))],
    ['Family objectives', p => p.objectives.map(html).join('<br>') || 'To capture'],
    ['Needs a decision', p => html(activeDecision(p)?.question ||
      (p.planning?.conclusion ? 'None waiting' : 'Assessment pending'))],
    ['School dates', p => p.planning?.school ? html(clip(p.planning.school.text, 150)) : 'Pending'],
    ['Work dates', p => p.planning?.work ? html(clip(p.planning.work.text, 150)) : 'Pending'],
    ['Checklist', p => html(p.tasks.length + ' in working plan' + (draftRun(p) ? ' · Draft available' : ''))],
  ];
  return `<div class="section-head page-title"><h1>Compare scenarios</h1><a href="#/scenarios">All scenarios</a></div>
    ${all.length < 2 ? '<p>Add another scenario to compare move windows, timing conflicts and family priorities.</p>' : ''}
    ${all.length ? `<div class="panel comparison" role="region" aria-label="Scenario comparison" tabindex="0"><table>
      <thead><tr><th scope="col">Planning detail</th>${all.map(p => `<th scope="col">
        <button type="button" data-action="scenario-open" data-id="${html(p.id)}">${html(p.name)}</button></th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, value]) => `<tr><th scope="row">${label}</th>${all.map(p => `<td>${value(p)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>` : '<button type="button" class="primary" data-action="new">New scenario</button>'}`;
}
