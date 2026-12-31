export function overview(_params, data) {
  return Object.values(data.profiles || {}).filter(Boolean).map((p) => ({ id:p.id, name:p.name, source:p.source, destination:p.destination, year:p.year, objectives:p.objectives||[], family:p.family||[], openTasks:(p.tasks||[]).filter(t=>!t.done), events:p.events||[], updated:p.updated||null }));
}
export function profile({id}, data) {
  const p=(data.profiles||{})[id];
  if(!p) throw Object.assign(new Error(`no relocation profile ${id}`),{status:404});
  return p;
}
export function saveProfile({id,profile}, data, _who, now=Date.now()) {
  if(!/^[a-z0-9-]{1,48}$/.test(id)) throw Object.assign(new Error('id must use lowercase letters, digits and dashes'),{status:400});
  if(!profile || typeof profile!=='object' || Array.isArray(profile)) throw Object.assign(new Error('profile must be an object'),{status:400});
  return {profiles:{...(data.profiles||{}),[id]:{...profile,id,updated:now}}};
}
