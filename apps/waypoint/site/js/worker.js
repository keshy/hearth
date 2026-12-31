// One durable job per unanswered advisor question. The platform reruns next
// after restarts and calls finish with the model result.
export function next(data) {
  const profiles=data.profiles||{}, asks=[];
  for(const [id,p] of Object.entries(profiles)) for(const m of p.messages||[]) {
    if(m.role==='you' && m.pending && !m.processing) {
      m.processing=true;
      asks.push({id:`answer:${id}:${m.id}`,note:{profile:id,message:m.id},ask:{system:'You are Waypoint, a collaborative family relocation advisory team. Use the profile context. Give concise, warm, practical advice. Surface distinct Finance, Tax, Education, Work, Health and Community perspectives when useful; explain dependencies and trade-offs. Never invent personal facts or current legal, tax, immigration, medical or financial rules. Ask the family to disambiguate if blocked. Mark uncertain country-specific claims for verification by a qualified professional.',prompt:`Profile context: ${JSON.stringify({source:p.source,destination:p.destination,targetYear:p.year,family:p.family||[],objectives:p.objectives||[],preferences:p.preferences||[]})}\nQuestion: ${m.text}`,search:true}});
    }
  }
  return {asks};
}
export function finish(job, reply, data) {
  const id=job.note?.profile, p=(data.profiles||{})[id];
  if(!p) return {save:{}};
  const m=(p.messages||[]).find(x=>x.id===job.note.message);
  if(!m) return {save:{}};
  m.pending=false;m.processing=false;
  p.messages.push({id:`reply-${m.id}`,role:'Waypoint advisor team',text:reply.error?`Research paused: ${reply.error}. Your question is saved; you can ask again when the service is available.`:reply.text,sources:reply.sources||[],at:Date.now()});
  return {save:{profiles:{...data.profiles,[id]:p}}};
}
