// Headset mode: the phone sits in a VR viewer, the head steers and nods flap.
// Angles are radians. Heading is clockwise from north, pitch is up from the
// horizon, roll is clockwise as the wearer sees it.

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrapPi = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

// headPose turns a deviceorientation reading (degrees) into where the back
// of the phone, and so the wearer's face, is pointing. screenAngle is
// screen.orientation.angle: 90 or 270 in a headset.
export function headPose(alpha, beta, gamma, screenAngle = 90) {
  const [a, b, g, t] = [alpha, beta, gamma, screenAngle].map((d) => (d * Math.PI) / 180);
  const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
  // Device to earth (x east, y north, z up), R = Rz(alpha) Rx(beta) Ry(gamma).
  const R = [
    [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg],
    [sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg],
    [-cb * sg, sb, cb * cg],
  ];
  const apply = (v) => R.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
  const forward = apply([0, 0, -1]);
  const up = apply([Math.sin(t), Math.cos(t), 0]);
  const right = apply([Math.cos(t), -Math.sin(t), 0]);
  return {
    yaw: Math.atan2(forward[0], forward[1]),
    pitch: Math.asin(clamp(forward[2], -1, 1)),
    roll: Math.atan2(-right[2], up[2]),
  };
}

// Nods: a quick dip of the head is one wingbeat. Slow looks down don't count.
export const NOD = { rate: 1.1, rearm: 0.25, smooth: 0.5 };

export function newNod() {
  return { pitch: null, t: 0, rate: 0, armed: true, since: 0 };
}

// nodStep feeds one head pitch sample (radians, at time t in seconds) and
// returns true when it completes a nod.
export function nodStep(n, pitch, t) {
  if (n.pitch === null) {
    Object.assign(n, { pitch, t });
    return false;
  }
  const dt = t - n.t;
  if (dt <= 0) return false;
  const raw = (pitch - n.pitch) / dt;
  n.rate = n.rate * NOD.smooth + raw * (1 - NOD.smooth);
  n.pitch = pitch;
  n.t = t;
  if (n.armed && n.rate < -NOD.rate) {
    n.armed = false;
    n.since = t;
    return true;
  }
  if (!n.armed && n.rate > -0.2 && t - n.since > NOD.rearm) n.armed = true;
  return false;
}

// Steering follows the gaze: look somewhere and the bird banks round to go
// there. Small glances around don't turn it.
export const GAZE = { dead: 0.26, full: 0.9, dive: -0.95 };

export function gazeSteer(lookYaw, heading) {
  const d = wrapPi(lookYaw - heading);
  if (Math.abs(d) < GAZE.dead) return 0;
  return clamp((d - Math.sign(d) * GAZE.dead) / (GAZE.full - GAZE.dead), -1, 1);
}

// Looking steeply down dives; anything gentler is just enjoying the view.
export function gazePitch(pitch) {
  return pitch < GAZE.dive ? -clamp((GAZE.dive - pitch) / 0.35, 0, 1) : 0;
}
