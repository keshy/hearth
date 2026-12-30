// Talks to the platform's rooms API (/_api/rooms). A player is a random
// token this browser keeps, plus a name and an avatar.

const TOKEN = "games.player";
const PROFILE = "games.profile";

function token() {
  let t = localStorage.getItem(TOKEN);
  if (!t) {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    t = [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(TOKEN, t);
  }
  return t;
}

export const profile = {
  get() {
    try { return JSON.parse(localStorage.getItem(PROFILE)) || null; } catch { return null; }
  },
  set(p) { localStorage.setItem(PROFILE, JSON.stringify(p)); },
};

// Player names carry the avatar so everyone sees it: "🦁 Adi".
export function playerName() {
  const p = profile.get();
  return p ? `${p.avatar} ${p.name}` : "";
}

export class RoomError extends Error {
  constructor(status, body) {
    super(body?.error || `request failed (${status})`);
    this.status = status;
    this.body = body;
  }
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
  if (!res.ok) throw new RoomError(res.status, data);
  return data;
}

export const api = {
  list: () => call("GET", "/_api/rooms").then((d) => d.rooms),
  create: (game, max, title, state) => call("POST", "/_api/rooms", { game, max, title, name: playerName(), state }),
  get: (id, since = 0, signal) => fetch(`/_api/rooms/${id}?since=${since}`, { headers: { "X-Player": token() }, cache: "no-store", signal })
    .then(async (r) => { const d = await r.json().catch(() => null); if (!r.ok) throw new RoomError(r.status, d); return d; }),
  join: (id, bot) => call("POST", `/_api/rooms/${id}/players`, bot ? { name: bot, bot: true } : { name: playerName() }),
  leave: (id, pid) => call("DELETE", `/_api/rooms/${id}/players/${pid}`),
  put: (id, version, change) => call("PUT", `/_api/rooms/${id}`, { version, ...change }),
  close: (id) => call("DELETE", `/_api/rooms/${id}`),
};

// watch keeps a room fresh: each answer comes back as soon as anything
// changes (or every 25 seconds anyway, which also keeps you "online").
// A request that hangs (Wi-Fi dropped, phone slept) is abandoned after 40
// seconds, and coming back to the page asks again straight away.
// Returns stop(); stop.poke() re-asks now.
export function watch(id, onRoom, onGone) {
  let stopped = false;
  let ctl = null;
  let wakeRetry = null;
  (async () => {
    let since = 0;
    while (!stopped) {
      ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 40000);
      try {
        const room = await api.get(id, since, ctl.signal);
        if (stopped) return;
        since = room.version;
        onRoom(room);
      } catch (e) {
        if (stopped) return;
        if (e.status === 404 || e.body?.code === "game_disabled") { stop(); onGone(e); return; }
        if (e.name !== "AbortError") await new Promise((r) => { wakeRetry = r; setTimeout(r, 2000); });
        // A poke aborts the wait: ask for the whole room, not just what's newer.
        since = 0;
      } finally {
        clearTimeout(timer);
        wakeRetry = null;
      }
    }
  })();
  const onVisible = () => { if (document.visibilityState === "visible") stop.poke(); };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onVisible);
  function stop() {
    stopped = true;
    ctl?.abort();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onVisible);
  }
  stop.poke = () => { if (stopped) return; wakeRetry?.(); ctl?.abort(); };
  return stop;
}
