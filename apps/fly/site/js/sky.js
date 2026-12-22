// Sun position and the look of the light at a time and place.

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// sunElevation is the sun's height above the horizon in degrees.
export function sunElevation(ms, lat, lng) {
  const d = ms / 86400000 + 2440587.5 - 2451545.0;
  const g = rad(357.529 + 0.98560028 * d);
  const q = 280.459 + 0.98564736 * d;
  const L = rad(q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const e = rad(23.439 - 0.00000036 * d);
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24;
  const ha = rad(gmst * 15 + lng) - ra;
  const phi = rad(lat);
  return deg(Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha)));
}

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const smooth = (lo, hi, x) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

// The 3D city photos are taken in daylight, so the time of day is painted
// over them: warm at golden hour, blue and dim at night.
const NIGHT = { tint: [0.55, 0.66, 1.0], bright: 0.34, desat: 0.35 };
const TWILIGHT = { tint: [0.9, 0.78, 0.95], bright: 0.62, desat: 0.15 };
const GOLDEN = { tint: [1.1, 0.93, 0.78], bright: 0.98, desat: 0 };
const DAY = { tint: [1, 1, 1], bright: 1.04, desat: 0 };

// grade is the color treatment for a sun elevation and weather dimming
// (0 clear … 1 dark storm).
export function grade(elevation, gloom = 0) {
  let g;
  if (elevation <= -8) g = NIGHT;
  else if (elevation <= -1) g = blend(NIGHT, TWILIGHT, smooth(-8, -1, elevation));
  else if (elevation <= 6) g = blend(TWILIGHT, GOLDEN, smooth(-1, 6, elevation));
  else g = blend(GOLDEN, DAY, smooth(6, 18, elevation));
  const day = smooth(-4, 10, elevation);
  return {
    tint: mix(g.tint, [0.92, 0.95, 1], gloom * 0.5 * day),
    bright: g.bright * (1 - gloom * 0.3 * day),
    desat: Math.min(0.6, g.desat + gloom * 0.3),
  };
}

function blend(a, b, t) {
  return { tint: mix(a.tint, b.tint, t), bright: lerp(a.bright, b.bright, t), desat: lerp(a.desat, b.desat, t) };
}

// nightness is how much the city's own lights show: none in daylight,
// coming on through dusk, full once the sky is dark.
export function nightness(elevation) {
  return 1 - smooth(-9, -1.5, elevation);
}

// phase names the light for the time chip.
export function phase(elevation) {
  if (elevation <= -8) return { label: "Night", icon: "🌙" };
  if (elevation <= -1) return { label: "Twilight", icon: "🌆" };
  if (elevation <= 8) return { label: "Golden hour", icon: "🌅" };
  return { label: "Daytime", icon: "☀️" };
}

// atLocalHour is the UTC time, on the city's current day, when its clock
// shows `hour` (0–24, fractions allowed).
export function atLocalHour(nowMs, offsetSeconds, hour) {
  const local = nowMs + offsetSeconds * 1000;
  const midnight = local - (((local % 86400000) + 86400000) % 86400000);
  return midnight + hour * 3600000 - offsetSeconds * 1000;
}

// localHour is the city's clock as a fractional hour.
export function localHour(ms, offsetSeconds) {
  const local = ms + offsetSeconds * 1000;
  return ((((local % 86400000) + 86400000) % 86400000) / 3600000);
}

// clock formats a fractional hour as "6:30 PM".
export function clock(hour) {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
