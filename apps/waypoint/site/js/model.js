import { clip, list } from "./plan.js";

export function publicSources(value) {
  return list(value).filter(source => /^https?:\/\/[^\s]+$/i.test(source?.url || '') && source.url.length <= 1400)
    .slice(0, 4).map(source => ({ title: clip(source.title, 160) || 'Source', url: source.url }));
}

export function parse(text) {
  if (typeof text !== 'string') return {};
  try {
    const value = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    const nested = value?.result || value?.response;
    return nested && typeof nested === 'object' ? nested : value || {};
  }
  catch { return {}; }
}

export function modelText(value, max, depth = 0) {
  if (typeof value === 'string') return clip(value, max);
  if (!value || typeof value !== 'object' || depth > 3) return '';
  return clip(Object.values(value).slice(0, 8).map(item => modelText(item, max, depth + 1))
    .filter(Boolean).join('\n'), max);
}

export function plain(value, limit) {
  const text = clip(value, limit);
  return /^(?:\{|\[|\x60)/.test(text) ? '' : text;
}

export function asChecklist(value) {
  const rows = Array.isArray(value) ? value : list(value?.items || value?.milestones);
  return rows.slice(0, 24).map(item => ({
    key: clip(item?.key, 48), title: modelText(item?.title, 140),
    owner: modelText(item?.owner, 100), detail: modelText(item?.detail, 320),
    date: clip(item?.date, 10), offset: Number.isInteger(item?.offset) ? item.offset : null,
    after: clip(item?.after, 48), existingId: clip(item?.existingId, 48),
  }));
}
