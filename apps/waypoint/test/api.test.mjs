import test from 'node:test';
import assert from 'node:assert/strict';
import { askAdvisors, overview, profile, runScenario, saveMilestone, saveProfile } from '../site/js/api.js';
import { calendarFile, isDate, planIssues, publishChecklist, putTask, queue, readProfile, revise, shift, startRun, timeline, updateDetails } from '../site/js/plan.js';
import { board, compare } from '../site/js/views.js';
import { finish, next, publicSources } from '../site/js/worker.js';

const fixture = () => readProfile({
  name: 'One scenario', year: '2028', moveDate: '2028-08-31', source: 'US', destination: 'India',
}, 'sample');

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
  p.approvedRevision = p.revision;
  const output = calendarFile(p, new Date('2028-01-01T00:00:00Z'));
  assert.match(output, /DTSTART;VALUE=DATE:20280602/);
  assert.match(output, /SUMMARY:Early\\, school\\; records/);
  assert.match(output.replace(/\r\n /g, ''), /\\nBEGIN:VEVENT/);
  assert.ok(output.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  revise(p);
  assert.throws(() => calendarFile(p), /Approve/);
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
  assert.match(board(posted), /Use in a scenario run/);
  assert.doesNotMatch(board(posted), /School visit|Review milestone/);
  assert.doesNotMatch(compare([posted]), /Check school calendars/);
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

test('only a successful scenario run publishes the checklist and links its prerequisite dates', () => {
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
  const posted = finish(synthesis, reply, researched).save['p-sample'];
  assert.equal(posted.checklistRunId, started.answer.run);
  assert.equal(posted.runs[0].checklist[0].scheduledDate, '2028-06-02');
  assert.equal(posted.tasks[1].after, posted.tasks[0].id);
  assert.equal(posted.approvedRevision, null);
  assert.match(compare([posted]), /Schools drive the schedule/);

  const rerunning = askAdvisors({ id: p.id, review: true }, { 'p-sample': posted });
  assert.equal(rerunning.answer.run, rerunning.answer.turn);
  const second = peerReplies(reports(rerunning.save));
  const [newSynthesis] = next(second).asks;
  const blocked = finish(newSynthesis, { text: '{"clarification":"Which school term matters?","checklist":[]}' }, second).save['p-sample'];
  assert.equal(blocked.runs.at(-1).state, 'needs_input');
  assert.equal(blocked.checklistRunId, posted.checklistRunId);
  assert.deepEqual(blocked.tasks, posted.tasks);

  updateDetails(second['p-sample'], { destination: 'Portugal', autoReview: true });
  revise(second['p-sample'], Date.now(), true);
  assert.deepEqual(finish(newSynthesis, reply, second).save, {});
  assert.equal(second['p-sample'].runs.at(-1).state, 'queued');
  assert.equal(second['p-sample'].checklistRunId, posted.checklistRunId);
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
