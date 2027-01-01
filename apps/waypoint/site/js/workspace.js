import { approved, approvedPlan, draftChanges, draftRun, latestRun, milestoneDate, planIssues, readyForResearch, timeline } from './plan.js';
import { activeDecision } from './workflow.js';
import { publicSources } from './model.js';
import { calendar, checklist, html, runPanel } from './views.js';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dateLabel = date => date ? dateFormat.format(new Date(date)) : 'Unscheduled';
const route = profile => [profile.source || 'Starting place', profile.destination || 'Destination'].map(html).join(' → ');
const timing = work => work?.window ? dateLabel(work.window.start) + ' – ' + dateLabel(work.window.end) : '';
const nav = (href, label, active) => `<a href="#/${href}"${active ? ' aria-current="page"' : ''}>${label}</a>`;

export function workspaceStatus(p) {
  if (activeDecision(p)) return 'Needs your decision';
  if (draftRun(p)?.revision === p.revision) return 'Draft ready to review';
  const phase = p.planning?.phase;
  if (['school', 'work', 'reconcile', 'draft'].includes(phase)) return 'Advisors working';
  if (phase === 'failed') return 'Research paused';
  if (approved(p)) return 'Plan approved';
  if (p.tasks.length) return 'Working plan';
  return readyForResearch(p) ? 'Ready to start' : 'Brief incomplete';
}

export function scenarioHeader(p, tab) {
  return `<header class="workspace-header">
    <div class="section-head"><div><p class="workspace-route">${route(p)} · ${html(p.year || 'Year to decide')}</p>
      <strong class="workspace-name">${html(p.name)}</strong></div>
      <button type="button" data-action="chat">Ask advisors</button></div>
    <nav class="workspace-tabs" aria-label="Scenario workspace">${nav('overview', 'Overview', tab === 'overview')}
      ${nav('plan', 'Plan', ['plan', 'calendar', 'approved'].includes(tab))}${nav('brief', 'Brief', tab === 'brief')}</nav>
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
  return `<section class="panel decision-card"><h2>Needs your input</h2>
    <h3>${html(decision.question)}</h3>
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
      <label><span>Confirm a new move date <small>(optional)</small></span><input type="date" name="moveDate"></label></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="actions"><button class="primary">Save decision and continue</button>
        <button type="button" data-action="discuss-decision">Discuss with advisors</button></div>
    </form></section>`;
}

function nextStep(p) {
  const work = p.planning;
  const proposed = draftRun(p);
  if (proposed?.revision === p.revision) return `<section class="panel next-step"><h2>Review the draft plan</h2>
    <p>${html(proposed.answer || 'The advisors prepared milestones based on your scenario.')}</p>
    <a class="button primary" href="#/plan">Review plan changes</a></section>`;
  if (work?.phase === 'failed') return `<section class="panel next-step"><h2>Research paused</h2><p>${html(work.failure)}</p>
    <button type="button" class="primary" data-action="planning">Retry this step</button></section>`;
  if (!readyForResearch(p)) return `<section class="panel next-step"><h2>Complete the brief</h2>
    <p>Add the starting place, destination and target year to begin.</p><a class="button primary" href="#/brief">Edit brief</a></section>`;
  if (!work) return `<section class="panel next-step"><h2>Start planning</h2>
    <p>Education and Employment will work through the timing together.</p>
    <button type="button" class="primary" data-action="planning">Start planning</button></section>`;
  if (proposed && work.phase === 'complete') return `<section class="panel next-step"><h2>The draft needs a refresh</h2>
    <p>The brief or milestones changed. The advisors can use the research already saved.</p>
    <button type="button" class="primary" data-action="planning">Refresh draft</button></section>`;
  if (work.phase === 'complete') return `<section class="panel next-step"><h2>${approved(p) ? 'Plan approved' : 'Your working plan'}</h2>
    <a class="button" href="#/plan">View plan</a></section>`;
  return `<section class="panel next-step"><h2>${work.phase === 'draft' ? 'Preparing your draft' : 'Advisors are working'}</h2>
    <p>${work.phase === 'draft' ? 'The team is turning the findings and saved decisions into milestones.' :
      'Education and Employment are working through the timing. They’ll ask here if there’s a choice only your family can make.'}</p></section>`;
}

export function overviewPage(p) {
  const work = p.planning;
  const decision = activeDecision(p);
  const answered = (work?.decisions || []).filter(item => item.state === 'answered').slice(-3).reverse();
  const latest = latestRun(p);
  return `<div class="section-head page-title"><h1>Scenario overview</h1>
    ${decision ? '' : `<span class="scenario-status">${html(workspaceStatus(p))}</span>`}</div>
    ${decision ? decisionCard(decision) : nextStep(p)}
    <div class="overview"><section class="panel">
      <h2>Move timing</h2>
      <p>${p.moveDate ? 'Family target · ' + dateLabel(p.moveDate) : 'Target year · ' + html(p.year || 'To decide')}</p>
      ${timing(work) ? `<p>Working window · ${html(timing(work))}</p>` : ''}
      ${work?.conclusion ? `<p class="copy">${html(work.conclusion)}</p>` : ''}
      ${p.objectives.length ? `<ul>${p.objectives.map(item => `<li>${html(item)}</li>`).join('')}</ul>` : ''}
      <a href="#/brief">Open brief →</a>
    </section><section class="panel">
      <h2>Advisor work</h2>
      <ul class="work-list">
        <li><strong>Education</strong><span>${work?.school ? 'Findings saved' : work?.phase === 'school' ? 'Checking school timing' : 'Pending'}</span></li>
        <li><strong>Employment</strong><span>${work?.work ? 'Reply saved' : work?.phase === 'work' ? 'Checking Education’s question' : 'Waiting on Education'}</span></li>
      </ul>
      ${work?.school?.question ? `<div class="exchange"><strong>Education → Employment</strong><p>${html(work.school.question)}</p>
        ${work.work?.reply ? `<strong>Employment replies</strong><p class="copy">${html(work.work.reply)}</p>` : ''}</div>` : ''}
      ${evidence('Education findings and sources', work?.school)}${evidence('Employment findings and sources', work?.work)}
    </section></div>
    ${answered.length ? `<section class="panel history"><h2>Decisions made</h2>${answered.map(item =>
      `<div><strong>${html(item.question)}</strong><p class="copy">${html([item.option, item.answer].filter(Boolean).join(' · '))}</p></div>`).join('')}</section>` : ''}
    ${latest?.kind !== 'workflow' && latest?.state === 'needs_input' && latest.clarification ?
      `<section class="panel history"><h2>Question from the full advisor review</h2><p>${html(latest.clarification)}</p>
      <button type="button" data-action="discuss-run">Discuss with advisors</button></section>` : ''}
    <details class="full-review"><summary>Full advisor review</summary>${runPanel(p)}</details>`;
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
  return `<section class="panel draft-preview"><div class="section-head"><h2>Proposed plan changes</h2>
    <span class="status">${fresh ? 'Ready for review' : 'Out of date'}</span></div>
    ${draft.answer ? `<p>${html(draft.answer)}</p>` : ''}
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
    <nav class="view-switch" aria-label="Plan view">${nav('plan', 'Checklist', mode === 'plan')}${nav('calendar', 'Calendar', mode === 'calendar')}
      ${previous ? nav('approved', 'Approved version', mode === 'approved') : ''}</nav></div>`;
  if (mode === 'approved' && previous) {
    const version = { ...p, ...previous };
    return heading + `<section class="panel"><div class="section-head"><h2>Approved version</h2>
      <button type="button" data-action="export">Export approved calendar (.ics)</button></div>
      <p>Move day · ${dateLabel(previous.moveDate)}${previous.at ? ' · Approved ' + dateLabel(previous.at) : ''}</p>
      <ul class="work-list">${timeline(version).map(task => `<li><strong>${html(task.title)}</strong>
        <span>${html(task.owner)} · ${dateLabel(milestoneDate(version, task))}</span></li>`).join('')}</ul></section>`;
  }
  return heading + `${draft ? draftPreview(p, draft) : ''}
    <div class="plan-layout"><div>${mode === 'calendar' ? calendar(p, month) : checklist(p)}</div>
    <section class="panel approval"><h2>Approval &amp; export</h2>
      ${previous ? `<p>Approved plan · ${dateLabel(previous.moveDate)}${previous.at ? ' · Approved ' + dateLabel(previous.at) : ''}</p>
        <button type="button" data-action="export">Export approved calendar (.ics)</button>` :
        '<p>Approve the working plan to export its dates.</p>'}
      ${!approved(p) && issues.length && p.tasks.length ? `<ul class="issues">${issues.map(issue => `<li>${html(issue)}</li>`).join('')}</ul>` : ''}
      ${p.tasks.length && !approved(p) && !issues.length ? '<button type="button" class="primary" data-action="approve">Approve working plan</button>' : ''}
    </section></div>`;
}

export function comparePage(all) {
  const rows = [
    ['Route', route],
    ['Timing', p => p.moveDate ? dateLabel(p.moveDate) : html(timing(p.planning) || p.year || 'Undecided')],
    ['Status', p => html(workspaceStatus(p))],
    ['Family objectives', p => p.objectives.map(html).join('<br>') || 'To capture'],
    ['Needs a decision', p => html(activeDecision(p)?.question ||
      (p.planning?.conclusion ? 'None waiting' : 'Assessment pending'))],
    ['Education', p => html(p.planning?.school?.text || 'Pending')],
    ['Employment', p => html(p.planning?.work?.text || 'Pending')],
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
