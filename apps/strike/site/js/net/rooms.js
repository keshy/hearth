// The platform's rooms API (/_api/rooms) for finding and joining matches,
// and its live channel (/_api/rooms/{id}/live) for the match itself.

const TOKEN = "strike.player";

export function token() {
  let t = localStorage.getItem(TOKEN);
  if (!t) {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    t = [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(TOKEN, t);
  }
  return t;
}

async function call(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { "X-Player": token(), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `request failed (${res.status})`);
  return data;
}

export const rooms = {
  // Only matches whose host is still there (a host whose browser closed leaves a dead room behind).
  list: () => call("GET", "/_api/rooms").then((d) => d.rooms.filter((r) => r.game === "strike" && r.players.some((p) => p.id === r.host && p.online))),
  create: (name, title, state) => call("POST", "/_api/rooms", { game: "strike", max: 8, title, name, state }),
  get: (id) => call("GET", `/_api/rooms/${id}`),
  join: (id, name) => call("POST", `/_api/rooms/${id}/players`, { name }),
  leave: (id, pid) => call("DELETE", `/_api/rooms/${id}/players/${pid}`).catch(() => {}),
  put: (id, version, change) => call("PUT", `/_api/rooms/${id}`, { version, ...change }),
  close: (id) => call("DELETE", `/_api/rooms/${id}`).catch(() => {}),
};

// Live is one WebSocket to the room: send(d, to) and on(msg) for
// {t:"hello"|"join"|"leave"|"m"} messages from the server.
export class Live {
  constructor(id, onMsg, onClose) {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/_api/rooms/${id}/live?player=${token()}`);
    this.ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      onMsg(m);
    };
    this.ws.onclose = () => onClose?.();
    this.ready = new Promise((ok, fail) => {
      this.ws.onopen = ok;
      this.ws.onerror = fail;
    });
  }
  send(d, to) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(to ? { to, d } : { d }));
  }
  // sendJSON sends an already-encoded message to one player.
  sendJSON(json, to) {
    if (this.ws.readyState === 1) this.ws.send(`{"to":${JSON.stringify(to)},"d":${json}}`);
  }
  close() {
    this.ws.onclose = null;
    this.ws.close();
  }
}
