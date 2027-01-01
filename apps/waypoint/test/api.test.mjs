import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptPlanDraft, answerDecision, askAdvisors, overview, profile, runScenario, saveMilestone, saveProfile } from '../site/js/api.js';
import { approvePlan, calendarFile, isDate, planIssues, publishChecklist, putTask, readProfile, revise, shift, startRun, timeline, updateDetails } from '../site/js/plan.js';
import { appendQuestion, chatEntries, newQuestion } from '../site/js/chat.js';
import { board } from '../site/js/views.js';
import { comparePage, planPage, progressPanel } from '../site/js/workspace.js';
import { milestoneTimeline } from '../site/js/milestones.js';
import { activeDecision, syncPlanning } from '../site/js/workflow.js';
import { finish, next } from '../site/js/worker.js';
import { publicSources } from '../site/js/model.js';

const fixture = () => readProfile({
  name: 'One scenario', year: '2028', moveDate: '2028-08-31', source: 'US', destination: 'India',
}, 'sample');

// The worker still accepts pending questions created by earlier releases.
function queue(p, text, now) {
  const turn = newQuestion(p, text, now);
  p.messages.push(turn);
  return turn;
}

test('gateway actions save one scenario at a time and preserve existing board', () => {
  const legacy = { profiles: { sample: { ...fixture(), messages: [{ role: 'you', text: 'Keep me' }] } } };
  const changed = saveProfile({ id: 'sample', profile: { name: 'New name' } }, legacy);
  const data = { ...legacy, ...changed.save };
  assert.equal(changed.answer.id, 'sample');
  assert.equal(overview({}, data).length, 1);
  assert.equal(profile({ id: 'sample' }, data).name, 'New name');
  assert.equal(profile({ id: 'sample' }, data).messages[0].text, 'Keep me');
  assert.throws(() => profile({ id: 'constructor' }, data), /No relocation scenario/);
  assert.throws(() => saveProfile({ id: 'sample', profile: { year: '2029' } }, data), /within the target year/);
});

test('calendar uses stable milestone IDs and rejects invalid, circular and out of order dates', () => {
  const p = fixture();
  putTask(p, { id: 'later', title: 'Later', owner: 'Owner B', date: '2028-07-31' });
  putTask(p, { id: 'earlier', title: 'Early, school; records', owner: 'Owner A', offset: -90 });
  assert.equal(timeline(p)[0].id, 'earlier');
  assert.equal(shift('2028-03-01', -1), '2028-02-29');
  assert.equal(isDate('2027-02-29'), false);
  const { save } = saveMilestone({ id: p.id, milestone: { id: 'earlier', done: true } }, { 'p-sample': p });
  assert.equal(save['p-sample'].tasks.find(t => t.id === 'earlier').done, true);
  assert.throws(() => calendarFile(p), /Approve/);
  putTask(p, { id: 'earlier', after: 'later' });
  assert.match(planIssues(p).join(' '), /falls before/);
  putTask(p, { id: 'later', after: 'earlier' });
  assert.match(planIssues(p).join(' '), /circular/);
  putTask(p, { id: 'earlier', after: '', detail: 'அ'.repeat(65) + '\nBEGIN:VEVENT' });
  approvePlan(p);
  const output = calendarFile(p, new Date('2028-01-01T00:00:00Z'));
  assert.match(output, /DTSTART;VALUE=DATE:20280602/);
  assert.match(output, /SUMMARY:Early\\, school\\; records/);
  assert.match(output.replace(/\r\n /g, ''), /\\nBEGIN:VEVENT/);
  assert.ok(output.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  revise(p);
  assert.match(calendarFile(p), /DTSTART;VALUE=DATE:20280602/);
});

function reports(data, withConsultation = false) {
  const asks = next(data).asks;
  assert.equal(asks.length, 6);
  for (const job of asks) {
    const text = withConsultation && job.note.stage === 'education' ?
      JSON.stringify({ report: { summary: 'Current report' }, consult: {
        to: 'Work Advisor', question: 'Can employer onboarding wait for school intake?',
      } }) :
      'Current report';
    const { save } = finish(job, { text, sources: [] }, data);
    data = { ...data, ...save };
  }
  return data;
}

function peerReplies(data) {
  for (const job of next(data).asks) {
    assert.match(job.note.stage, /^x-/);
    const { save } = finish(job, { text: '{"reply":"Work can start remotely until the school term."}' }, data);
    data = { ...data, ...save };
  }
  return data;
}

test('advisor questions can discuss the plan and suggest a run without publishing any milestone', () => {
  const p = fixture();
  const turn = queue(p, 'When should we start?');
  putTask(p, { id: 'manual', title: 'Family milestone', owner: 'Parent', offset: -140 });
  p.approvedRevision = p.revision;
  let data = { 'p-sample': p };
  const asks = next(data).asks;
  assert.equal(next(data, { running: [asks[0].id] }).asks.length, 5);
  data = reports(data);
  const [synthesis] = next(data).asks;
  assert.equal(synthesis.note.stage, 'team');
  assert.equal(synthesis.note.kind, 'question');
  assert.match(synthesis.ask.prompt, /Current report/);
  const reply = { text: '{"answer":"Check school calendars","clarification":"Which term?","scenarioUpdate":"Account for the school term","checklist":[{"title":"School visit","owner":"Parent"}],"proposals":[{"title":"School visit","offset":-90}]}' };
  const posted = finish(synthesis, reply, data).save['p-sample'];
  assert.equal(posted.messages[0].state, 'answered');
  assert.equal(posted.messages[0].scenarioUpdate, 'Account for the school term');
  assert.equal(posted.messages[0].proposals, undefined);
  assert.equal(posted.approvedRevision, p.approvedRevision);
  assert.equal(posted.tasks.length, 1);
  assert.equal(posted.checklistRunId, null);
  assert.match(board(posted), /Update plan/);
  assert.doesNotMatch(board(posted), /School visit|Review milestone/);
  assert.doesNotMatch(comparePage([posted]), /Check school calendars/);
  assert.deepEqual(finish(synthesis, reply, { 'p-sample': posted }).save, {});
  assert.equal(turn.state, 'queued');
  revise(data['p-sample']);
  assert.equal(finish(synthesis, reply, data).save['p-sample'].messages[0].state, 'answered');
});

test('an advisor message goes to its recipient and the team lead sees the actual reply', () => {
  const p = fixture();
  queue(p, 'Can we move before the school term?');
  const data = reports({ 'p-sample': p }, true);
  const jobs = next(data).asks;
  assert.deepEqual(jobs.map(job => job.note.stage), ['x-work']);
  assert.match(jobs[0].ask.system, /Employment advisor answering a direct advisor message/);
  assert.match(jobs[0].ask.prompt, /Can employer onboarding wait for school intake/);
  assert.match(jobs[0].ask.prompt, /"from":"Education"/);
  const replied = peerReplies(data);
  const [synthesis] = next(replied).asks;
  assert.equal(synthesis.note.stage, 'team');
  assert.match(synthesis.ask.prompt, /Work can start remotely until the school term/);
  assert.match(board(replied['p-sample']), /Education to Employment/);
  assert.match(board(replied['p-sample']), /Employment replies/);
});

test('a large existing scenario can queue more questions without changing its history or plan', () => {
  const p = fixture();
  p.messages = [{ id: 'old', role: 'you', text: 'Archived question', state: 'answered', answer: 'a'.repeat(78000) }];
  let data = { 'p-sample': p };
  for (let i = 0; i < 7; i++) {
    const queued = askAdvisors({ id: p.id, question: 'New question ' + i }, data, {}, Date.now() + i);
    assert.equal(queued.answer.state, 'queued');
    assert.ok(Object.keys(queued.save)[0].startsWith('c-sample-'));
    data = { ...data, ...queued.save };
  }
  assert.deepEqual(data['p-sample'].messages, p.messages);
  assert.ok(Object.keys(data).filter(key => key.startsWith('c-')).length > 1);
  assert.equal(overview({}, data)[0].pendingQuestions, 7);
  assert.equal(profile({ id: p.id }, data).messages.length, 8);
  const job = next(data).asks.find(item => item.note.kind === 'question');
  assert.match(job.ask.prompt, /New question 0/);
  const result = finish(job, { text: '{"report":"One advisor replied."}' }, data);
  assert.equal(Object.keys(result.save)[0], job.note.key);
  assert.equal(chatEntries(p, { ...data, ...result.save }).length, 8);
  const page = data[job.note.key];
  const cancelled = { ...page, messages: page.messages.map(turn => turn.id === job.note.turn ? { ...turn, state: 'cancelled' } : turn) };
  assert.deepEqual(finish(job, { text: 'Late reply' }, { ...data, [job.note.key]: cancelled }).save, {});
});

test('a full chat page rolls over at a sortable key even for the longest scenario ID', () => {
  const p = readProfile({}, 'a'.repeat(48));
  const data = {};
  for (let i = 0; i < 13; i++) {
    const turn = newQuestion(p, 'Message ' + i, 1790000000000 + i);
    turn.state = 'answered';
    const { key, page } = appendQuestion(p, data, turn);
    assert.ok(key.length <= 64);
    data[key] = page;
  }
  assert.equal(Object.keys(data).length, 2);
  assert.equal(chatEntries(p, data).length, 13);
  assert.equal(data[Object.keys(data).sort().at(-1)].messages.length, 1);
});

test('Progress distinguishes waiting, actively checking and a draft ready to review', () => {
  const p = fixture();
  syncPlanning(p, 50);
  assert.match(progressPanel(p, 'overview', []), /Waiting to run/);
  const [job] = next({ 'p-sample': p }).asks;
  const active = progressPanel(p, 'overview', [job.id]);
  assert.match(active, /Checking school dates/);
  assert.doesNotMatch(active, /Waiting to run/);
  p.planning.phase = 'complete';
  p.runs = [{ id: 'new-draft', revision: p.revision, state: 'completed' }];
  p.draftRunId = 'new-draft';
  assert.match(progressPanel(p, 'overview', []), /Draft ready.*Review changes/);
});

test('Plan leads with the saved milestone dates and keeps the checklist below it', () => {
  const p = fixture();
  putTask(p, { id: 'after', title: 'Unpack', owner: 'Parent', date: '2028-09-02' });
  putTask(p, { id: 'before', title: 'Request school records', owner: 'Parent', offset: -90, done: true });
  putTask(p, { id: 'unknown', title: 'Pick a carrier', owner: 'Parent' });
  p.runs = [{ id: 'current-draft', state: 'completed', revision: p.revision,
    checklist: [{ id: 'suggested', title: 'Draft-only task', date: '2028-06-01' }] }];
  p.draftRunId = 'current-draft';
  const chart = milestoneTimeline(p, p.runs[0]);
  assert.ok(chart.indexOf('Request school records') < chart.indexOf('Move day'));
  assert.ok(chart.indexOf('Move day') < chart.indexOf('Unpack'));
  assert.match(chart, /datetime="2028-06-02"/);
  assert.match(chart, /milestone-done">Done/);
  assert.match(chart, /1 milestone needs a date/);
  assert.doesNotMatch(chart, /Pick a carrier|Draft-only task/);
  const page = planPage(p, '2028-08', 'plan');
  assert.ok(page.indexOf('id="milestone-heading"') < page.indexOf('id="plan-checklist"'));
  assert.ok(page.indexOf('id="plan-checklist"') < page.indexOf('id="plan-draft"'));
  assert.match(page, /Pick a carrier/);
});

test('a first draft can show relative milestones without an invented move date', () => {
  const p = readProfile({ year: '2028' }, 'draft-test');
  const draft = { revision: 0, checklist: [
    { id: 'before', title: 'Before the move', offset: -30 },
    { id: 'later', title: 'After the move', offset: 1 },
  ] };
  const chart = milestoneTimeline(p, draft);
  assert.match(chart, /Draft timeline/);
  assert.match(chart, /30 days before/);
  assert.match(chart, /1 day after/);
  assert.match(chart, /Date to set/);
  assert.doesNotMatch(chart, /task-edit|datetime=/);
  assert.doesNotMatch(milestoneTimeline(p, { ...draft, revision: -1 }), /Draft timeline/);
});

test('chat can get the next free slot during a scenario run', () => {
  const p = fixture();
  const run = startRun(p, '', 100);
  const question = queue(p, 'What if we wait until September?', 200);
  const data = { 'p-sample': p };
  const running = next(data).asks.filter(job => job.note.turn === run.id).slice(0, 2).map(job => job.id);
  const asks = next(data, { now: 300, running }).asks;
  assert.equal(asks[0].note.turn, question.id);
  assert.ok(asks.some(job => job.note.turn === run.id));
});

test('only a successful scenario run stages a checklist, and applying it links prerequisite dates', () => {
  const p = fixture();
  const data = { 'p-sample': p };
  const started = runScenario({ id: p.id, note: 'Account for the school term' }, data);
  const startedProfile = started.save['p-sample'];
  assert.equal(startedProfile.messages.length, 0);
  const researched = peerReplies(reports(started.save));
  const [synthesis] = next(researched).asks;
  assert.equal(synthesis.note.kind, 'run');
  assert.match(synthesis.ask.prompt, /Account for the school term/);
  const reply = { text: JSON.stringify({ answer: { summary: 'Schools drive the schedule' }, checklist: [
    { key: 'records', title: 'Request school records', owner: 'Parent', offset: -90 },
    { key: 'enroll', title: 'Confirm enrollment', owner: 'Parent', offset: -20, after: 'records' },
  ] }) };
  const proposed = finish(synthesis, reply, researched).save;
  assert.equal(proposed['p-sample'].draftRunId, started.answer.run);
  assert.equal(proposed['p-sample'].tasks.length, 0);
  const posted = acceptPlanDraft({ id: p.id, runId: started.answer.run }, proposed).save['p-sample'];
  assert.equal(posted.checklistRunId, started.answer.run);
  assert.equal(posted.runs[0].checklist[0].scheduledDate, '2028-06-02');
  assert.equal(posted.tasks[1].after, posted.tasks[0].id);
  assert.equal(posted.approvedRevision, null);

  const rerunning = askAdvisors({ id: p.id, review: true }, { 'p-sample': posted });
  assert.equal(rerunning.answer.run, rerunning.answer.turn);
  const second = peerReplies(reports(rerunning.save));
  const [newSynthesis] = next(second).asks;
  const blocked = finish(newSynthesis, { text: '{"clarification":"Which school term matters?","checklist":[]}' }, second).save['p-sample'];
  assert.equal(blocked.runs.at(-1).state, 'needs_input');
  assert.equal(blocked.checklistRunId, posted.checklistRunId);
  assert.deepEqual(blocked.tasks, posted.tasks);

  updateDetails(second['p-sample'], { destination: 'Portugal' });
  revise(second['p-sample']);
  syncPlanning(second['p-sample']);
  assert.deepEqual(finish(newSynthesis, reply, second).save, {});
  assert.equal(second['p-sample'].planning.phase, 'school');
  assert.equal(second['p-sample'].checklistRunId, posted.checklistRunId);
});

test('a saved brief starts work, a family answer resumes the same case, and the draft keeps the approved calendar', () => {
  const p = fixture();
  putTask(p, { id: 'old', title: 'Keep counselor informed', owner: 'Parent', offset: -30 });
  approvePlan(p, 1);
  const initial = saveProfile({ id: p.id, profile: { schoolTiming: 'Finish the school year first' } }, { 'p-sample': p }, {}, 10);
  let data = initial.save;
  const complete = (stage, body, clock) => {
    const jobs = next(data, { now: clock }).asks;
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].note.phase, stage);
    data = finish(jobs[0], { text: JSON.stringify(body), sources: [] }, data, { now: clock }).save;
    return jobs[0];
  };
  const workflowId = data['p-sample'].planning.id;
  complete('school', { report: 'The kids should move after the last term.', question: 'Can onboarding wait?' }, 20);
  const employment = complete('work', { report: 'A transfer might start earlier.', reply: 'Onboarding may need to precede school intake.' }, 30);
  assert.match(employment.ask.prompt, /Can onboarding wait/);
  complete('reconcile', { summary: 'Employer dates are uncertain', decision: {
    question: 'Can one parent travel ahead?', why: 'The transfer might start before the school term ends.',
    options: [{ label: 'Move together', impact: 'May need a later employer start.' }, { label: 'Stagger the move' }],
  } }, 40);
  const decision = activeDecision(data['p-sample']);
  assert.match(comparePage([data['p-sample']]), /Can one parent travel ahead/);
  assert.equal(next(data).asks.length, 0);
  assert.throws(() => answerDecision({ id: p.id, decisionId: 'wrong', note: 'Yes' }, data), /already changed/);
  data = answerDecision({ id: p.id, decisionId: decision.id, optionId: decision.options[1].id,
    moveDate: '2028-08-15' }, data, {}, 50).save;
  assert.equal(data['p-sample'].planning.id, workflowId);
  assert.equal(data['p-sample'].planning.decisions[0].state, 'answered');
  const drafting = complete('draft', { answer: 'Plan for staggered travel', checklist: [
    { key: 'records', title: 'Get school records', owner: 'Parent', offset: -45 },
  ] }, 60);
  assert.match(drafting.ask.prompt, /Stagger the move/);
  assert.match(drafting.ask.prompt, /Onboarding may need to precede school intake/);
  const finished = data['p-sample'];
  assert.equal(finished.planning.phase, 'complete');
  assert.equal(finished.tasks.length, 1);
  const oldCalendar = calendarFile(finished);
  assert.match(oldCalendar, /DTSTART;VALUE=DATE:20280831/);
  assert.doesNotMatch(oldCalendar, /Get school records/);
  const applied = acceptPlanDraft({ id: p.id, runId: finished.draftRunId }, data).save['p-sample'];
  assert.equal(applied.tasks.length, 2);
  assert.doesNotMatch(calendarFile(applied), /Get school records/);
  approvePlan(applied, 80);
  assert.match(calendarFile(applied), /Get school records/);
  assert.match(calendarFile(applied), /DTSTART;VALUE=DATE:20280815/);
});

test('a changed employment constraint reuses school research and discards stale work', () => {
  const p = fixture();
  syncPlanning(p, 10);
  let data = { 'p-sample': p };
  const [school] = next(data).asks;
  data = finish(school, { text: '{"report":"School findings","question":"Can the employer wait?"}' }, data).save;
  const [oldWork] = next(data).asks;
  const revised = saveProfile({ id: p.id, profile: { workTiming: 'Start date just moved by a month' } }, data, {}, 20).save;
  const [newWork] = next(revised).asks;
  assert.equal(newWork.note.phase, 'work');
  assert.match(newWork.ask.prompt, /School findings/);
  assert.notEqual(newWork.id, oldWork.id);
  assert.deepEqual(finish(oldWork, { text: '{"report":"Stale finding"}' }, revised).save, {});
});

test('reruns refresh generated work and retain family edits, completed milestones and their prerequisites', () => {
  const p = fixture();
  putTask(p, { id: 'manual', title: 'Manual work', owner: 'Parent', offset: -180 });
  const first = startRun(p, '', 100);
  assert.equal(publishChecklist(p, first, [
    { key: 'prep', title: 'Gather records', owner: 'Parent', offset: -90 },
    { key: 'done', title: 'Send forms', owner: 'Parent', offset: -70, after: 'prep' },
    { key: 'edited', title: 'Visit schools', owner: 'Parent', offset: -60 },
    { key: 'old', title: 'Research old school', owner: 'Parent', offset: -50 },
  ]), true);
  first.state = 'completed';
  p.tasks.find(t => t.title === 'Send forms').done = true;
  const edited = p.tasks.find(t => t.title === 'Visit schools');
  putTask(p, { id: edited.id, owner: 'Spouse' });
  const second = startRun(p, 'Choose a new school', 200);
  assert.equal(publishChecklist(p, second, [
    { key: 'visit', existingId: edited.id, title: 'Visit schools', owner: 'Advisor', offset: -30 },
    { key: 'new', title: 'Submit new application', owner: 'Parent', offset: -25, after: 'visit' },
  ]), true);
  assert.deepEqual(p.tasks.map(t => t.title).sort(), [
    'Gather records', 'Manual work', 'Send forms', 'Submit new application', 'Visit schools',
  ]);
  assert.equal(p.tasks.find(t => t.id === edited.id).owner, 'Spouse');
  assert.equal(p.tasks.find(t => t.title === 'Submit new application').after, edited.id);
  assert.equal(p.tasks.find(t => t.title === 'Send forms').done, true);
  assert.equal(first.checklist.find(t => t.title === 'Send forms').done, false);
  assert.equal(p.checklistRunId, second.id);
});

test('legacy questions recover and research links require an HTTP(S) URL', () => {
  const p = readProfile({ messages: [{ pending: true, role: 'you', text: 'Old question' }] }, 'old');
  assert.equal(p.messages[0].state, 'failed');
  assert.equal(p.messages[0].kind, 'question');
  const legacy = readProfile({ messages: [
    { id: 'answer', kind: 'question', answer: 'Talk about school', proposals: [{ title: 'Old suggestion' }] },
    { id: 'review', kind: 'review', state: 'answered', answer: 'Legacy plan review' },
  ] }, 'old');
  assert.equal(legacy.runs[0].state, 'legacy');
  assert.doesNotMatch(board(legacy), /Old suggestion|Legacy plan review/);
  assert.deepEqual(publicSources([
    { url: 'javascript:alert(1)' }, { url: 'https://example.org/', title: 'Example' },
  ]), [{ url: 'https://example.org/', title: 'Example' }]);
});
