import test from 'node:test';
import assert from 'node:assert/strict';
import { overview, profile, saveMilestone, saveProfile } from '../site/js/api.js';
import { calendarFile, isDate, planIssues, putTask, queue, readProfile, revise, shift, timeline, updateDetails } from '../site/js/plan.js';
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

test('research stages resume, honor concurrent progress and discard stale replies', () => {
  const p = fixture();
  const turn = queue(p, 'When should we start?', 'question');
  let data = { 'p-sample': p };
  const asks = next(data).asks;
  assert.equal(asks.length, 6);
  assert.equal(next(data, { running: [asks[0].id] }).asks.length, 5);
  for (const job of asks) {
    const { save } = finish(job, { text: 'Current report', sources: [] }, data);
    data = { ...data, ...save };
  }
  const [synthesis] = next(data).asks;
  assert.equal(synthesis.note.stage, 'team');
  assert.match(synthesis.ask.prompt, /Current report/);
  const reply = { text: '{"answer":"Check school calendars","clarification":"Which term?","proposals":[{"title":"School visit","offset":-90}]}' };
  const posted = finish(synthesis, reply, data).save['p-sample'];
  assert.equal(posted.messages[0].state, 'answered');
  assert.equal(posted.messages[0].proposals[0].offset, -90);
  assert.deepEqual(finish(synthesis, reply, { 'p-sample': posted }).save, {});
  assert.equal(turn.state, 'queued');
  updateDetails(data['p-sample'], { destination: 'Portugal', autoReview: true });
  revise(data['p-sample']);
  const stale = finish(synthesis, reply, data).save['p-sample'];
  assert.equal(stale.messages[0].state, 'superseded');
  assert.equal(stale.messages[1].kind, 'review');
});

test('legacy questions recover and research links require an HTTP(S) URL', () => {
  const p = readProfile({ messages: [{ pending: true, role: 'you', text: 'Old question' }] }, 'old');
  assert.equal(p.messages[0].state, 'failed');
  assert.equal(p.messages[0].kind, 'question');
  assert.deepEqual(publicSources([
    { url: 'javascript:alert(1)' }, { url: 'https://example.org/', title: 'Example' },
  ]), [{ url: 'https://example.org/', title: 'Example' }]);
});
