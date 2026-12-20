// The shopping assistant: answers from the family's own receipts (where an
// item is cheapest, what was spent) and plans store trips, with Google
// Search for things the receipts don't cover.

import { byCategory, distanceKm, itemKey, money } from "./stats.js";

const SYSTEM_BUDGET = 22000;
const PROMPT_LIMIT = 30000;

export const STARTERS = [
  "Where are eggs cheapest?",
  "Plan my store visits for: milk, eggs, bananas, rice, paneer, coffee, bread, apples, yogurt, dish soap",
  "What did we spend on groceries this month?",
  "Which prices went up the most?",
  "Is Costco actually cheaper for us?",
  "Where should I buy basmati rice?",
];

// context writes the books as compact text, the items the question names first.
export function context({ items, stores, summaries, receipts, settings }, question = "", now = new Date()) {
  const cur = settings.currency || "USD";
  const home = settings.home?.lat != null ? settings.home : null;
  const homeAddress = settings.home?.address || "";
  const byId = new Map(stores.map((s) => [s.id, s]));
  const sum = new Map(summaries.map((s) => [s.store.id, s]));
  const name = (id) => byId.get(id)?.name || id;
  const out = [];
  out.push(`Today is ${now.toISOString().slice(0, 10)}. Money is in ${cur}.`);
  out.push(home ? `Home: ${home.address} (${home.lat.toFixed(4)}, ${home.lng.toFixed(4)}).` : homeAddress ? `Home: ${homeAddress} (not found on the map, so no distances).` : "Home address: not set. If a question needs it, ask them to add it in Selavu's settings (⚙️).");
  out.push("\nStores (name | address | distance from home | visits | spent | last visit):");
  for (const s of stores) {
    const st = sum.get(s.id);
    const d = home ? distanceKm(home, s) : null;
    out.push(`- ${s.name} | ${[s.address, s.city].filter(Boolean).join(", ") || "address unknown"} | ${d == null ? "?" : `${(d * 0.621).toFixed(1)} mi`} | ${st?.visits || 0} | ${money(st?.total || 0, cur)} | ${st?.last || "-"}`);
  }
  const month = now.toISOString().slice(0, 7);
  const cats = byCategory(receipts, `${month}-01`).map((c) => `${c.category} ${money(c.total, cur)}`).join(", ");
  out.push(`\nThis month by category: ${cats || "nothing yet"}.`);
  const words = itemKey(question).split(" ").filter((w) => w.length > 2);
  const score = (it) => (words.some((w) => it.key.includes(w)) ? 1000 : 0) + it.count;
  const ranked = [...items.values()].sort((a, b) => score(b) - score(a));
  out.push("\nItem prices (latest price per unit at each store, with date; lowest seen in brackets):");
  let size = out.join("\n").length;
  let left = 0;
  for (const it of ranked) {
    const per = Object.values(it.stores).sort((a, b) => a.last - b.last)
      .map((s) => `${name(s.storeId)} ${money(s.last, cur)} (${s.lastDate}${s.min < s.last ? `, low ${money(s.min, cur)}` : ""})`).join("; ");
    const line = `- ${it.name} [per ${it.unit}, bought ${it.count}x]: ${per}`;
    if (size + line.length > SYSTEM_BUDGET - 2500) { left++; continue; }
    out.push(line);
    size += line.length + 1;
  }
  if (left) out.push(`(${left} less-bought items left out.)`);
  return out.join("\n");
}

export function system(data, question, now) {
  return `You are Selavu, the shopping and spending assistant for a family in the San Francisco Bay Area. You know their receipts from the last year, summarised below: the stores they use and what each item cost at each store.

How to answer:
- Use their own prices first, and say when a price is old (more than about 2 months). For things their receipts don't cover, you may search the web for typical current prices at nearby stores, and say that's from the web.
- "Where is X cheapest": name the store, the price per unit and when it was paid, and the runner-up. Mention if the difference is small.
- The family's home address is below. "Near me", "nearby" and "on my way" mean near home, and every trip starts and ends at home unless they say otherwise.
- Planning store visits for a list: decide which store to buy each thing at, balancing price against extra stops and distance from home. Group the list by store, give a sensible order for the trip as a loop from home and back (name roughly how far each stop is), say what it should cost roughly and how much the plan saves against buying everything at one store. If an item has never been bought, suggest the likeliest store among theirs.
- Spending questions: give the numbers plainly, with a short comparison when useful.
- Be brief and practical. Use short paragraphs and "- " bullet lists; **bold** for store names in plans. No tables.

${context(data, question, now)}`.slice(0, SYSTEM_BUDGET + 2000);
}

export function prompt(history, question) {
  const turns = history.map((m) => `${m.role === "me" ? "Me" : "Selavu"}: ${m.text}`);
  const tail = `\n\nMe: ${question}`;
  while (turns.length && turns.join("\n").length + tail.length > PROMPT_LIMIT) turns.shift();
  return (turns.length ? `Our conversation so far:\n${turns.join("\n")}` : "") + tail;
}

// render turns the assistant's light markdown into safe HTML.
export function render(text) {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>");
  const html = [];
  let list = null;
  for (const raw of String(text).split("\n")) {
    const line = raw.trimEnd();
    const m = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/);
    if (m) {
      const tag = m[1] ? "ol" : "ul";
      if (list !== tag) { if (list) html.push(`</${list}>`); html.push(`<${tag}>`); list = tag; }
      html.push(`<li>${inline(m[2])}</li>`);
      continue;
    }
    if (list) { html.push(`</${list}>`); list = null; }
    if (!line.trim()) continue;
    const h = line.match(/^#{1,4}\s+(.*)$/);
    html.push(h ? `<h4>${inline(h[1])}</h4>` : `<p>${inline(line)}</p>`);
  }
  if (list) html.push(`</${list}>`);
  return html.join("");
}
