import {
  acceptDraft, approved, latestRun, milestoneDate, planIssues, profileKey, profilesIn, putTask,
  readProfile, reject, revise, startRun, storedProfile, updateDetails, validId,
} from './plan.js';
import { appendQuestion, chatEntries, newQuestion } from './chat.js';
import { activeDecision, advancePlanning, answerTiming, syncPlanning } from './workflow.js';

function find(data, id) {
  return storedProfile(data, id) || reject('No relocation scenario with that ID.', 404);
}

export function overview(_params, data) {
  return profilesIn(data).map(p => ({
    id: p.id, name: p.name, source: p.source, destination: p.destination, year: p.year,
    moveDate: p.moveDate, objectives: p.objectives, approved: approved(p),
    openTasks: p.tasks.filter(task => !task.done).map(task => ({ ...task, date: milestoneDate(p, task) })),
    pendingQuestions: chatEntries(p, data).filter(({ turn }) => turn.state === 'queued').length,
    checklistRunId: p.checklistRunId,
    draftRunId: p.draftRunId,
    planning: p.planning ? { phase: p.planning.phase, window: p.planning.window, decision: activeDecision(p)?.question } : null,
    latestRun: latestRun(p) ? { id: latestRun(p).id, state: latestRun(p).state } : null,
  }));
}

export function profile({ id }, data) {
  const p = find(data, id);
  return { ...p, messages: chatEntries(p, data).map(entry => entry.turn), approved: approved(p), issues: planIssues(p),
    tasks: p.tasks.map(task => ({ ...task, scheduledDate: milestoneDate(p, task) })) };
}

const result = (p, answer) => ({ save: { [profileKey(p.id)]: p }, answer });

export function saveProfile({ id, profile: input }, data, _who = {}, now = Date.now()) {
  if (!validId(id)) reject('Use 1 to 48 lowercase letters, digits or dashes for the ID.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) reject('Provide a profile object.');
  const p = storedProfile(data, id) || readProfile({}, id);
  updateDetails(p, input);
  if (input.tasks !== undefined) {
    if (!Array.isArray(input.tasks) || input.tasks.length > 60) reject('Provide up to 60 milestones.');
    p.tasks = input.tasks.map(task => ({ id: task?.id })).filter(task => validId(task.id));
    if (new Set(p.tasks.map(task => task.id)).size !== p.tasks.length) reject('Milestone IDs must be unique.');
    for (const task of input.tasks) {
      if (!task || typeof task !== 'object' || Array.isArray(task)) reject('Each milestone must be an object.');
      putTask(p, task);
    }
  }
  revise(p);
  syncPlanning(p, now);
  return result(p, { id, revision: p.revision });
}

export function askAdvisors({ id, question, review }, data, _who = {}, now = Date.now()) {
  const p = find(data, id);
  if (review === true) {
    const run = startRun(p, question, now);
    return result(p, { id, turn: run.id, run: run.id, state: run.state });
  }
  const turn = newQuestion(p, question, now);
  const { key, page } = appendQuestion(p, data, turn);
  return { save: { [key]: page }, answer: { id, turn: turn.id, state: turn.state } };
}

export function runScenario({ id, note }, data, _who = {}, now = Date.now()) {
  const p = find(data, id);
  const run = startRun(p, note, now);
  return result(p, { id, run: run.id, state: run.state });
}

export function planScenario({ id, note }, data, _who = {}, now = Date.now()) {
  const p = find(data, id);
  advancePlanning(p, note, now);
  return result(p, { id, phase: p.planning.phase, decision: activeDecision(p) });
}

export function answerDecision({ id, decisionId, optionId, note, moveDate }, data, _who = {}, now = Date.now()) {
  const p = find(data, id);
  answerTiming(p, decisionId, { optionId, note, moveDate }, now);
  return result(p, { id, phase: p.planning.phase, decisionId });
}

export function acceptPlanDraft({ id, runId }, data) {
  const p = find(data, id);
  const run = acceptDraft(p, runId);
  return result(p, { id, runId: run.id, milestones: p.tasks.length });
}

export function saveMilestone({ id, milestone }, data, _who = {}, now = Date.now()) {
  const p = find(data, id);
  if (!milestone || typeof milestone !== 'object' || Array.isArray(milestone)) reject('Provide a milestone object.');
  const task = putTask(p, milestone);
  if (Object.keys(milestone).some(key => !['id', 'done'].includes(key))) revise(p);
  return result(p, { id, milestone: task, revision: p.revision });
}
