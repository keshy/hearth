import test from 'node:test';
import assert from 'node:assert/strict';
import { overview, profile, saveProfile } from '../site/js/api.js';
import { next, finish } from '../site/js/worker.js';

test('API can save, list and read separate relocation profiles',()=>{
  const saved=saveProfile({id:'portugal-2029',profile:{name:'Lisbon',year:'2029',objectives:['school']}},{profiles:{}} ,{},100);
  assert.equal(profile({id:'portugal-2029'},saved).name,'Lisbon');
  assert.equal(overview({},saved)[0].year,'2029');
  assert.throws(()=>profile({id:'missing'},saved),/no relocation profile/);
});
test('background advisor reply persists to the right profile',()=>{
  const data={profiles:{a:{id:'a',messages:[{id:'q1',role:'you',text:'When should we start?',pending:true}]},b:{id:'b',messages:[]}}};
  const jobs=next(data);assert.equal(jobs.asks.length,1);
  const result=finish(jobs.asks[0],{text:'Start with school calendars.',sources:[]},data);
  assert.equal(result.save.profiles.a.messages[0].pending,false);
  assert.match(result.save.profiles.a.messages[1].text,/school calendars/);
  assert.equal(result.save.profiles.b.messages.length,0);
});
