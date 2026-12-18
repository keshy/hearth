// Pictures: photos and drawings the child shows (shrunk, then kept on the
// home server so the chat can show them later and the artist can use them),
// and pictures Chandramouli draws with the house's image model. This app may
// paint without the admin password, up to its daily allowance.

const MAX_SIDE = 1280;
const POLL_MS = 2000;
const GIVE_UP_MS = 4 * 60 * 1000;

export const pictureKey = (kind) => {
  const r = crypto.getRandomValues(new Uint8Array(5));
  return `${kind}-${Date.now().toString(36)}${[...r].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

export const pictureURL = (key, version) => `/_api/image/files/${key}.jpg${version ? `?v=${version}` : ""}`;

// shrink turns a photo from the camera or library into a JPEG of at most
// 1280 pixels a side: {blob, data (base64), mime}.
export async function shrink(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => loadImage(file));
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("couldn't read that picture"))), "image/jpeg", 0.85));
  const data = await new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.readAsDataURL(blob);
  });
  return { blob, data, mime: "image/jpeg" };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(img.src); resolve(img); };
    img.onerror = () => reject(new Error("couldn't read that picture"));
    img.src = URL.createObjectURL(file);
  });
}

async function failure(res) {
  const b = await res.json().catch(() => ({}));
  const e = new Error(b.error || `HTTP ${res.status}`);
  e.status = res.status;
  return e;
}

export async function upload(key, blob) {
  const res = await fetch(`/_api/image/files/${key}.jpg`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
  if (!res.ok) throw await failure(res);
  return res.json(); // {state, version}
}

export async function paint(key, prompt, aspect, refs = []) {
  const res = await fetch("/_api/image/jobs", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobs: [{ key, prompt, aspect, refs }] }),
  });
  if (!res.ok) throw await failure(res);
}

// finished waits until the picture is done; resolves {state, version, error}.
export async function finished(key, { alive = () => true } = {}) {
  const end = Date.now() + GIVE_UP_MS;
  while (Date.now() < end && alive()) {
    const res = await fetch(`/_api/image/jobs?keys=${key}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) {
      const st = (await res.json()).images?.[key];
      if (st && st.state !== "queued" && st.state !== "painting") return st;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  return { state: "error", error: "the drawing took too long" };
}

export async function forget(key) {
  await fetch(`/_api/image/files/${key}.jpg`, { method: "DELETE" }).catch(() => {});
}
