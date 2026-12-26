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
