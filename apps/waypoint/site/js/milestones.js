import { isDate, milestoneDate, timeline } from './plan.js';
import { html } from './views.js';

const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

function datedGroups(profile) {
  const events = timeline(profile).filter(task => milestoneDate(profile, task))
    .map(task => ({ task, date: milestoneDate(profile, task) }));
  if (isDate(profile.moveDate)) {
    events.push({ move: true, date: profile.moveDate });
    events.sort((a, b) => a.date.localeCompare(b.date) || Number(Boolean(b.move)) - Number(Boolean(a.move)));
  }
  const months = new Map();
  for (const event of events) {
    const month = event.date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(event);
  }
  return [...months].map(([month, items]) => ({
    label: monthFormat.format(new Date(month + '-01T00:00:00Z')), items,
    move: items.some(item => item.move),
  }));
}

function relativeGroups(profile) {
  if (isDate(profile.moveDate)) return [];
  const timed = profile.tasks.filter(task => Number.isInteger(task.offset))
    .sort((a, b) => a.offset - b.offset || a.title.localeCompare(b.title));
  if (!timed.length) return [];
  const before = timed.filter(task => task.offset < 0).map(task => ({ task }));
  const after = timed.filter(task => task.offset > 0).map(task => ({ task }));
  const move = [{ move: true }, ...timed.filter(task => task.offset === 0).map(task => ({ task }))];
  return [
    ...(before.length ? [{ label: 'Before move', items: before }] : []),
    { label: 'Move day', items: move, move: true },
    ...(after.length ? [{ label: 'After move', items: after }] : []),
  ];
}

function offsetText(offset) {
  if (!offset) return 'On move day';
  const days = Math.abs(offset);
  return days + (days === 1 ? ' day ' : ' days ') + (offset < 0 ? 'before' : 'after');
}

function eventRow(event, editable) {
  const timing = event.date ? `<time datetime="${event.date}">${dayFormat.format(new Date(event.date))}</time>` :
    event.move ? '<span class="milestone-day">Date to set</span>' : `<span class="milestone-day">${offsetText(event.task.offset)}</span>`;
  if (event.move) return `<li class="milestone-event move-event">${timing}<strong>Move day</strong></li>`;
  const { task } = event;
  return `<li class="milestone-event">${timing}
    ${editable ? `<button type="button" class="milestone-edit" data-action="task-edit"
      data-id="${html(task.id)}" aria-label="Edit ${html(task.title)} from timeline">${html(task.title)}</button>` :
      `<strong>${html(task.title)}</strong>`}
    ${task.done ? '<small class="milestone-done">Done</small>' : ''}</li>`;
}

function track(groups, label, id, editable) {
  return `<ol id="${id}" class="milestone-track" aria-label="${label}" tabindex="0">
    ${groups.map(group => `<li class="milestone-group${group.move ? ' has-move' : ''}">
      <h3>${group.label}</h3><ul>${group.items.map(event => eventRow(event, editable)).join('')}</ul></li>`).join('')}
  </ol>`;
}

export function milestoneTimeline(profile, draft) {
  const proposed = !profile.tasks.length && draft?.revision === profile.revision && Boolean(draft.checklist?.length);
  const version = proposed ? { ...profile, tasks: draft.checklist } : profile;
  const dated = datedGroups(version);
  const relative = relativeGroups(version);
  const undated = version.tasks.filter(task => !milestoneDate(version, task) && !Number.isInteger(task.offset)).length;
  const editable = !proposed;
  return `<section class="panel milestone-timeline" aria-labelledby="milestone-heading">
    <div class="section-head"><div><h2 id="milestone-heading">${proposed ? 'Draft timeline' : 'Milestone timeline'}</h2>
      ${proposed ? '<p class="status">Proposed dates</p>' : ''}</div><div class="actions">
      ${dated.length >= 4 ? `<div class="milestone-scroll actions" data-count="${dated.length}" role="group" aria-label="Scroll dated milestones">
        <button type="button" data-action="timeline-scroll" data-direction="-1" aria-label="Show earlier milestones" aria-controls="timeline-dates">←</button>
        <button type="button" data-action="timeline-scroll" data-direction="1" aria-label="Show later milestones" aria-controls="timeline-dates">→</button>
      </div>` : ''}
      ${editable && version.tasks.length >= 6 ? '<button type="button" class="timeline-checklist-link" data-action="plan-jump" data-target="plan-checklist">Checklist ↓</button>' : ''}
      ${draft ? '<button type="button" data-action="plan-jump" data-target="plan-draft">Review changes</button>' : ''}</div></div>
    ${dated.length ? track(dated, 'Milestones by month', 'timeline-dates', editable) : ''}
    ${relative.length ? `<p class="status relative-cue">Timed around move day. Set a move date to see these on the calendar.</p>
      ${track(relative, 'Milestones relative to move day', 'timeline-relative', editable)}` : ''}
    ${!dated.length && !relative.length && !undated ? '<p class="muted">Milestones will appear here as soon as dates are set.</p>' : ''}
    ${undated ? `<button type="button" class="milestone-undated" data-action="plan-jump"
      data-target="${proposed ? 'plan-draft' : 'plan-checklist'}">${undated} ${undated === 1 ? 'milestone needs a date' : 'milestones need dates'} ↓</button>` : ''}
  </section>`;
}
