const rooms = "/_api/rooms";
const game = "jam";

const validCode = /^[A-HJ-NP-Z]{4}$/;
export const roomCode = (value) => {
  const code = value.trim().toUpperCase();
  return validCode.test(code) ? code : null;
};

function playerToken() {
  const key = "jam.player";
  const saved = sessionStorage.getItem(key);
  if (saved) return saved;
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(key, token);
  return token;
}

export class RoomClock {
  samples = [];
  offset = null;
  rtt = null;
  delay = 24;

  sample(sent, remote, now = performance.now()) {
    const trip = now - sent;
    if (!Number.isFinite(remote) || !Number.isFinite(trip) || trip < 0 || trip > 900) return;
    this.samples.push({ trip, offset: remote - sent - trip / 2 });
    if (this.samples.length > 20) this.samples.shift();
    const sorted = [...this.samples].sort((a, b) => a.trip - b.trip);
    const best = sorted.slice(0, 3);
    const estimate = best.reduce((sum, x) => sum + x.offset, 0) / best.length;
    this.offset = this.offset === null || Math.abs(this.offset - estimate) > 150 ? estimate : this.offset + 0.2 * (estimate - this.offset);
    this.rtt = sorted[0].trip;
    const jitter = sorted[Math.floor((sorted.length - 1) * 0.85)].trip - this.rtt;
    this.delay = Math.min(85, Math.max(24, this.rtt / 2 + jitter + 15));
  }

  now() { return performance.now() + this.offset; }

  // Prefer the same delay for a peer's attack and release, even if the estimate changes mid-note.
  shift(at) { return Math.max(0, this.delay + at - this.now()); }
}

export class JamRoom {
  room = null;
  peers = new Map();
  clock = new RoomClock();
  retry = 0;
  connected = false;
  serverClock = false;

  constructor(events) {
    this.events = events;
    this.token = playerToken();
  }

  async request(method, path = "", body, signal) {
    const response = await fetch(rooms + path, {
      method, signal, cache: "no-store",
      headers: { "X-Player": this.token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 204) return null;
    const value = await response.json().catch(() => null);
    if (!response.ok || !value) {
      const error = new Error(value?.error || "Can't reach the Hearth room service.");
      error.status = response.status;
      error.value = value;
      throw error;
    }
    return value;
  }

  async enter(code, name, tempo) {
    const path = code ? "/" + code + "/players" : "";
    this.room = await this.request("POST", path, code ? { name } : {
      name, game, title: "Jam Room", max: 6, state: { tempo, origin: 0 },
    });
    this.watchController = new AbortController();
    this.events.change();
    this.watch(this.watchController.signal);
    this.connect();
  }

  async leave() {
    const room = this.room;
    this.stop();
    if (room) await this.request("DELETE", "/" + room.id + "/players/" + room.me);
  }

  stop() {
    this.room = null;
    this.watchController?.abort();
    clearTimeout(this.retryTimer);
    clearTimeout(this.clockTimer);
    this.connected = false;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.events.resetPeers();
    this.peers.clear();
    this.events.change();
  }

  async watch(signal) {
    let version = 0;
    while (!signal.aborted) {
      try {
        const timeout = AbortSignal.timeout(36000);
        const value = await this.request("GET", "/" + this.room.id + "?since=" + version, null, AbortSignal.any([signal, timeout]));
        if (signal.aborted) return;
        if (value.me) {
          version = value.version;
          if (version >= this.room.version) {
            if (value.host !== this.room.host && !this.serverClock) this.clock = new RoomClock();
            this.room = value;
            this.events.change();
          }
          continue;
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error.status !== 404 && error.status !== 403) {
          await new Promise((resolve) => setTimeout(resolve, 1600));
          continue;
        }
      }
      this.stop();
      this.events.gone();
      return;
    }
  }

  async setTempo(tempo) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const room = this.room;
      if (!room || room.host !== room.me || this.clock.offset === null) return;
      try {
        const value = await this.request("PUT", "/" + room.id, {
          version: room.version, state: { tempo, origin: this.clock.now() + 400 },
        });
        if (this.room?.id === room.id && this.room.version <= value.version) {
          this.room = value;
          this.events.change();
        }
        return;
      } catch (error) {
        if (error.status !== 409 || !error.value?.version) throw error;
        if (this.room?.id === room.id && this.room.version <= error.value.version) this.room = error.value;
      }
    }
    throw new Error("The room changed. Try setting the tempo again.");
  }

  connect() {
    const endpoint = new URL(rooms + "/" + this.room.id + "/live", location.href);
    endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    endpoint.searchParams.set("player", this.token);
    const ws = this.ws = new WebSocket(endpoint);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.clock = new RoomClock();
      this.serverClock = false;
      let probes = 0;
      const probe = () => {
        if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify({ clock: performance.now() }));
        // Older Hearth servers relay notes before they support the clock probe.
        if (!this.serverClock && this.connected && probes >= 4) {
          if (this.room.host === this.room.me) {
            this.clock.offset = performance.timeOrigin;
            this.events.change();
          } else {
            this.send({ type: "clock-request", sent: performance.now() }, "host");
          }
        }
        this.clockTimer = setTimeout(probe, ++probes < 5 ? 180 : 2500);
      };
      probe();
    };
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws) return;
      const message = JSON.parse(data);
      const { t, f, d, id } = message;
      if (t === "hello") {
        this.connected = true;
        this.retry = 0;
        for (const peer of message.peers) this.peers.set(peer, {});
        this.events.announce();
        this.events.change();
      } else if (t === "clock") {
        if (!this.serverClock) {
          this.clock = new RoomClock();
          this.serverClock = true;
        }
        this.clock.sample(message.echo, message.at);
        this.events.change();
      } else if (t === "join") {
        this.events.releasePeer(id);
        this.peers.set(id, {});
        this.events.announce(id);
        this.events.change();
      } else if (t === "leave") {
        this.peers.delete(id);
        this.events.releasePeer(id);
        this.events.change();
      } else if (t === "m" && d && this.peers.has(f)) {
        if (d.type === "clock-request" && this.room.host === this.room.me && this.clock.offset !== null && Number.isFinite(d.sent)) {
          this.send({ type: "clock-reply", sent: d.sent, at: this.clock.now() }, f);
        } else if (d.type === "clock-reply" && !this.serverClock && f === this.room.host) {
          this.clock.sample(d.sent, d.at);
          this.events.change();
        } else if (d.type === "instrument" && this.events.validInstrument(d.instrument)) {
          this.peers.set(f, { instrument: d.instrument, ready: d.ready === true, recording: d.recording === true });
          this.events.change();
        } else {
          this.events.note(f, d);
        }
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.connected = false;
      this.peers.clear();
      this.events.resetPeers();
      this.events.change();
      this.retryTimer = setTimeout(() => this.connect(), Math.min(5000, 400 * 2 ** this.retry++));
    };
  }

  send(d, to) {
    if (this.connected && this.ws?.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 16384) {
      this.ws.send(JSON.stringify({ d, to }));
    }
  }
}
