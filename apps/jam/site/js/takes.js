export const maxDuration = 300000;
export const maxNotes = 15000;
const maxHold = 7600;

// Use the recorder's monotonic clock for both local and translated peer events.
export class Take {
  constructor(start) {
    this.start = start;
    this.notes = new Map();
  }

  on(key, event, at) {
    if (this.notes.size >= maxNotes || this.notes.has(key) || at < this.start || at > this.start + maxDuration || at > this.stop) return;
    this.notes.set(key, {
      instrument: event.instrument, note: event.note, velocity: event.velocity,
      start: (at - this.start) / 1000, at,
    });
  }

  off(key, at) {
    const note = this.notes.get(key);
    if (note && note.off === undefined) note.off = Math.max(note.at, at);
  }

  finish(stop) {
    return [...this.notes.values()].filter((note) => note.at <= stop).map((note) => ({
      ...note,
      end: (Math.min(stop, note.at + maxHold, note.off ?? Infinity) - this.start) / 1000,
    }));
  }
}

let connection;
function db() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("hearth-jam", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("takes", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return connection;
}

async function transaction(mode, action) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("takes", mode);
    const request = action(tx.objectStore("takes"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export const allTakes = () => transaction("readonly", (store) => store.getAll());
export const writeTake = (take) => transaction("readwrite", (store) => store.put(take));
export const deleteTake = (id) => transaction("readwrite", (store) => store.delete(id));

export function timeLabel(seconds) {
  const count = Math.max(0, Math.floor(seconds));
  return String(Math.floor(count / 60)).padStart(2, "0") + ":" + String(count % 60).padStart(2, "0");
}
