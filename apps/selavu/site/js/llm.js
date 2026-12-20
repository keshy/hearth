// One call to the house's Gemini (/_api/llm), streamed: onText gets the
// reply so far as it's written. Resolves {text, sources}.
export async function callLLM({ system, prompt, media = [], search = false, fast = true, maxTokens = 4096, temperature = 0.3, onText = () => {} }) {
  const res = await fetch("/_api/llm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system, prompt, media, search, fast, maxTokens, temperature, stream: true }),
  });
  if (res.status === 429) throw new Error("Too many questions at once. Give it a few minutes.");
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new Error(b.error || `HTTP ${res.status}`);
  }
  if (!/ndjson/.test(res.headers.get("Content-Type") || "")) {
    const b = await res.json().catch(() => ({}));
    onText(b.text || "");
    return { text: b.text || "", sources: b.sources || [] };
  }
  let text = "", end = null;
  for await (const line of lines(res.body)) {
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.error) throw new Error(msg.error);
    if (msg.done) { end = msg; continue; }
    if (typeof msg.text === "string") { text += msg.text; onText(text); }
  }
  if (!end) throw new Error("the answer was cut off");
  return { text, sources: end.sources || [] };
}

async function* lines(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

// jsonIn finds the JSON object in a reply that may be fenced or chatty.
export function jsonIn(text) {
  const raw = String(text || "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  for (const c of [raw, raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)]) {
    try {
      const v = JSON.parse(c);
      if (v && typeof v === "object") return v;
    } catch { /* next */ }
  }
  return null;
}
