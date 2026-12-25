// The guns, built from simple parts with real proportions and finishes.
// A model points down -z with its grip at the origin; muzzle is where the
// barrel ends.

import * as THREE from "three";

const M = {};
function mats() {
  if (M.metal) return M;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  Object.assign(M, {
    metal: std({ color: 0x2b2c2f, metalness: 0.85, roughness: 0.38 }),
    steel: std({ color: 0x5d6066, metalness: 0.95, roughness: 0.25 }),
    black: std({ color: 0x18191b, metalness: 0.25, roughness: 0.55 }),
    polymer: std({ color: 0x222325, metalness: 0.05, roughness: 0.7 }),
    tan: std({ color: 0x8a7a5a, metalness: 0.05, roughness: 0.7 }),
    green: std({ color: 0x4a5438, metalness: 0.1, roughness: 0.65 }),
    wood: std({ color: 0x7a4a26, metalness: 0.05, roughness: 0.5 }),
    glass: std({ color: 0x1a3550, metalness: 0.9, roughness: 0.05, emissive: 0x050d18 }),
    blade: std({ color: 0xaab0b8, metalness: 1, roughness: 0.18 }),
    olive: std({ color: 0x55603f, metalness: 0.1, roughness: 0.6 }),
    red: std({ color: 0x8b1e1e, metalness: 0.1, roughness: 0.5 }),
    c4: std({ color: 0xb8a77a, metalness: 0, roughness: 0.8 }),
    led: new THREE.MeshBasicMaterial({ color: 0xff2020 }),
  });
  return M;
}

class Builder {
  constructor() {
    this.g = new THREE.Group();
    this.m = mats();
  }
  box(w, h, d, x, y, z, mat, rx = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.m[mat] || mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    this.g.add(m);
    return m;
  }
  cyl(r, len, x, y, z, mat, r2 = r, seg = 14) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, len, seg), this.m[mat] || mat);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    m.castShadow = true;
    this.g.add(m);
    return m;
  }
  grip(x, y, z, mat = "polymer", h = 0.11) {
    return this.box(0.032, h, 0.045, x, y - h / 2, z, mat, -0.28);
  }
  mag(z, mat = "metal", len = 0.18, curve = 0) {
    // Short pieces end to end, each tipped a little more forward.
    const n = curve ? 5 : 1;
    const l = (len + 0.03) / n;
    let y = 0.005, at = z;
    for (let i = 0; i < n; i++) {
      const a = curve * (i + 0.5) * 0.14;
      const dy = Math.cos(a) * l, dz = Math.sin(a) * l;
      this.box(0.028, l * 1.18, 0.062, 0, y - dy / 2, at - dz / 2, mat, a);
      y -= dy;
      at -= dz;
    }
  }
  scope(y, z, len = 0.3, r = 0.022) {
    this.cyl(r, len, 0, y, z, "black");
    this.cyl(r * 1.35, 0.06, 0, y, z - len / 2, "black", r * 1.15);
    this.cyl(r * 1.25, 0.05, 0, y, z + len / 2, "black", r * 1.1);
    const lens = this.cyl(r * 1.2, 0.004, 0, y, z - len / 2 - 0.03, "glass");
    this.box(0.012, 0.02, 0.025, 0, y - r - 0.008, z - len / 4, "metal");
    this.box(0.012, 0.02, 0.025, 0, y - r - 0.008, z + len / 4, "metal");
    return lens;
  }
  done(muzzleZ, muzzleY = 0.02, extra = {}) {
    this.g.userData.muzzle = new THREE.Vector3(0, muzzleY, muzzleZ);
    Object.assign(this.g.userData, extra);
    return this.g;
  }
}

const MODELS = {
  ak(b) {
    b.box(0.05, 0.075, 0.38, 0, 0.035, -0.05, "metal");
    b.box(0.046, 0.02, 0.3, 0, 0.082, -0.06, "metal");
    b.box(0.056, 0.055, 0.2, 0, 0.03, -0.34, "wood");
    b.cyl(0.0125, 0.36, 0, 0.032, -0.6, "steel");
    b.cyl(0.013, 0.24, 0, 0.068, -0.4, "wood");
    b.cyl(0.016, 0.05, 0, 0.032, -0.8, "metal");
    b.box(0.008, 0.035, 0.012, 0, 0.065, -0.74, "metal");
    b.box(0.03, 0.015, 0.03, 0, 0.098, -0.18, "metal");
    b.mag(-0.12, "metal", 0.2, 1);
    b.grip(0, -0.005, 0.07, "wood");
    b.box(0.042, 0.08, 0.3, 0, 0.0, 0.3, "wood", 0.08);
    b.box(0.044, 0.1, 0.02, 0, -0.015, 0.45, "black", 0.08);
    return b.done(-0.83, 0.032);
  },
  m4(b, o = {}) {
    b.box(0.05, 0.07, 0.34, 0, 0.035, -0.04, "black");
    b.box(0.03, 0.012, 0.42, 0, 0.076, -0.12, "metal");
    b.box(0.062, 0.062, 0.3, 0, 0.034, -0.36, "polymer");
    b.cyl(0.011, 0.3, 0, 0.034, -0.62, "metal");
    if (o.silenced) b.cyl(0.02, 0.19, 0, 0.034, -0.85, "black");
    else b.cyl(0.014, 0.05, 0, 0.034, -0.78, "metal");
    // A red dot sight
    b.box(0.03, 0.03, 0.06, 0, 0.1, -0.1, "black");
    b.cyl(0.018, 0.05, 0, 0.115, -0.1, "black");
    b.cyl(0.014, 0.003, 0, 0.115, -0.126, "glass");
    b.box(0.006, 0.04, 0.012, 0, 0.09, -0.48, "metal");
    b.mag(-0.12, "metal", 0.18, 0.4);
    b.grip(0, 0, 0.06, "polymer");
    b.cyl(0.016, 0.2, 0, 0.03, 0.2, "black");
    b.box(0.04, 0.085, 0.13, 0, 0.0, 0.33, "polymer");
    return b.done(o.silenced ? -0.95 : -0.8, 0.034, { sight: 0.115 });
  },
  famas(b) {
    b.box(0.055, 0.09, 0.62, 0, 0.03, -0.12, "polymer");
    b.box(0.03, 0.05, 0.4, 0, 0.11, -0.16, "polymer");
    b.box(0.02, 0.06, 0.03, 0, 0.09, -0.38, "polymer");
    b.cyl(0.011, 0.22, 0, 0.03, -0.52, "metal");
    b.mag(0.1, "metal", 0.15, 0.2);
    b.grip(0, -0.01, -0.06, "polymer");
    b.box(0.045, 0.1, 0.08, 0, 0.0, 0.25, "polymer");
    return b.done(-0.64, 0.03, { sight: 0.14 });
  },
  aug(b) {
    b.box(0.055, 0.08, 0.6, 0, 0.03, -0.1, "green");
    b.cyl(0.012, 0.25, 0, 0.03, -0.52, "metal");
    b.scope(0.11, -0.12, 0.18, 0.02);
    b.mag(0.1, "glass", 0.15, 0.2);
    b.grip(0, -0.01, -0.07, "green");
    b.box(0.03, 0.09, 0.03, 0, -0.04, -0.2, "green");
    return b.done(-0.66, 0.03, { sight: 0.11 });
  },
  sg(b) {
    MODELS.ak(b);
    b.scope(0.12, -0.1, 0.2, 0.02);
    return b.done(-0.83, 0.032, { sight: 0.12 });
  },
  awp(b) {
    b.box(0.055, 0.08, 0.5, 0, 0.03, -0.05, "green");
    b.cyl(0.014, 0.6, 0, 0.04, -0.6, "metal", 0.012);
    b.cyl(0.02, 0.08, 0, 0.04, -0.93, "black");
    b.scope(0.12, -0.08, 0.34, 0.026);
    b.box(0.018, 0.02, 0.05, 0.04, 0.06, 0.06, "metal");
    b.box(0.028, 0.1, 0.06, 0, -0.06, -0.05, "metal");
    b.grip(0, -0.01, 0.1, "green");
    b.box(0.05, 0.12, 0.3, 0, 0.0, 0.36, "green");
    return b.done(-0.97, 0.04, { sight: 0.12 });
  },
  sniper(b) {
    b.box(0.045, 0.06, 0.45, 0, 0.03, -0.05, "polymer");
    b.cyl(0.011, 0.5, 0, 0.04, -0.52, "metal");
    b.scope(0.1, -0.06, 0.3, 0.022);
    b.box(0.015, 0.02, 0.04, 0.035, 0.05, 0.05, "metal");
    b.mag(-0.02, "metal", 0.08);
    b.grip(0, -0.01, 0.1);
    b.box(0.04, 0.1, 0.28, 0, 0.0, 0.33, "polymer");
    return b.done(-0.8, 0.04, { sight: 0.1 });
  },
  smg(b) {
    b.box(0.045, 0.07, 0.26, 0, 0.03, -0.04, "polymer");
    b.box(0.022, 0.01, 0.2, 0, 0.07, -0.06, "metal");
    b.cyl(0.011, 0.12, 0, 0.03, -0.23, "metal");
    b.mag(0.0, "metal", 0.17);
    b.grip(0, -0.005, 0.07);
    b.box(0.015, 0.06, 0.2, 0, 0.02, 0.2, "metal");
    return b.done(-0.3, 0.03);
  },
  mp5(b) {
    b.cyl(0.026, 0.32, 0, 0.04, -0.06, "black");
    b.cyl(0.024, 0.22, 0, 0.035, -0.32, "black");
    b.mag(-0.08, "metal", 0.16, 0.8);
    b.grip(0, 0.005, 0.06);
    b.box(0.03, 0.025, 0.06, 0, 0.075, 0.06, "metal");
    b.box(0.035, 0.07, 0.2, 0, 0.02, 0.22, "polymer");
    return b.done(-0.44, 0.035);
  },
  p90(b) {
    b.box(0.06, 0.1, 0.48, 0, 0.02, -0.02, "polymer");
    b.box(0.045, 0.025, 0.3, 0, 0.083, -0.06, "glass");
    b.box(0.03, 0.035, 0.06, 0, 0.11, -0.05, "black");
    b.cyl(0.01, 0.06, 0, 0.03, -0.28, "metal");
    b.box(0.03, 0.05, 0.04, 0, -0.06, -0.05, "polymer");
    return b.done(-0.31, 0.03);
  },
  mac10(b) {
    b.box(0.05, 0.08, 0.24, 0, 0.03, -0.06, "black");
    b.cyl(0.01, 0.08, 0, 0.04, -0.21, "metal");
    b.box(0.03, 0.18, 0.04, 0, -0.08, 0.02, "black", -0.15);
    b.box(0.012, 0.012, 0.18, 0, 0.0, 0.14, "metal");
    return b.done(-0.25, 0.04);
  },
  shotgun(b) {
    b.box(0.05, 0.07, 0.25, 0, 0.03, -0.02, "black");
    b.cyl(0.013, 0.55, 0, 0.05, -0.42, "metal");
    b.cyl(0.013, 0.45, 0, 0.022, -0.36, "black");
    b.box(0.05, 0.05, 0.14, 0, 0.022, -0.32, "polymer");
    b.grip(0, 0, 0.09);
    b.box(0.044, 0.1, 0.28, 0, 0.0, 0.3, "polymer", 0.08);
    return b.done(-0.7, 0.05);
  },
  pistol(b, o = {}) {
    b.box(0.03, 0.035, 0.19, 0, 0.042, -0.06, o.mat || "black");
    b.box(0.028, 0.025, 0.15, 0, 0.012, -0.05, "polymer");
    if (o.silenced) b.cyl(0.016, 0.14, 0, 0.042, -0.22, "black");
    b.box(0.03, 0.11, 0.045, 0, -0.045, 0.01, "polymer", -0.22);
    b.box(0.006, 0.008, 0.01, 0, 0.064, -0.14, "metal");
    return b.done(o.silenced ? -0.3 : -0.16, 0.042);
  },
  deagle(b) {
    b.box(0.036, 0.045, 0.26, 0, 0.045, -0.09, "steel");
    b.box(0.03, 0.03, 0.19, 0, 0.01, -0.06, "steel");
    b.box(0.034, 0.12, 0.05, 0, -0.05, 0.01, "black", -0.22);
    return b.done(-0.23, 0.045);
  },
  smgpistol(b) {
    b.box(0.032, 0.05, 0.22, 0, 0.035, -0.08, "black");
    b.cyl(0.012, 0.08, 0, 0.04, -0.23, "metal");
    b.box(0.026, 0.15, 0.035, 0, -0.07, -0.08, "metal");
    b.box(0.03, 0.1, 0.04, 0, -0.04, 0.02, "polymer", -0.2);
    return b.done(-0.27, 0.04);
  },
  knife(b) {
    b.box(0.006, 0.03, 0.17, 0, 0.0, -0.11, "blade");
    b.box(0.007, 0.012, 0.05, 0, 0.012, -0.2, "blade", -0.35);
    b.box(0.04, 0.012, 0.012, 0, 0, -0.02, "metal");
    b.box(0.022, 0.028, 0.11, 0, -0.002, 0.04, "black");
    return b.done(-0.22, 0);
  },
  frag(b) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), b.m.olive);
    m.scale.set(1, 1.2, 1);
    b.g.add(m);
    b.box(0.012, 0.05, 0.012, 0.025, 0.03, 0, "metal");
    b.cyl(0.01, 0.015, 0, 0.045, 0, "metal");
    return b.done(0, 0);
  },
  flash(b) {
    const c = b.cyl(0.024, 0.1, 0, 0, 0, "steel");
    c.rotation.x = 0;
    b.box(0.012, 0.05, 0.012, 0.028, 0.03, 0, "metal");
    return b.done(0, 0);
  },
  smoke(b) {
    const c = b.cyl(0.027, 0.11, 0, 0, 0, "olive");
    c.rotation.x = 0;
    const band = b.cyl(0.028, 0.02, 0, 0.03, 0, "red");
    band.rotation.x = 0;
    return b.done(0, 0);
  },
  c4(b) {
    b.box(0.18, 0.05, 0.12, 0, 0, 0, "c4");
    b.box(0.09, 0.012, 0.07, -0.02, 0.031, 0, "black");
    b.box(0.03, 0.006, 0.02, 0.05, 0.03, -0.03, "led");
    b.cyl(0.004, 0.2, 0.05, 0.03, 0, "red");
    return b.done(0, 0, { led: b.g.children[2] });
  },
};

const MODEL_OF = { m4a1s: ["m4", { silenced: true }], m4a4: ["m4", {}], usp: ["pistol", { silenced: true }], mp5: ["mp5"], fiveseven: ["pistol", { mat: "steel" }], p250: ["pistol"], glock: ["pistol"] };

// gunModel builds the 3D model for a weapon id ("ak47") or model name.
export function gunModel(id, model) {
  const [name, opts] = MODEL_OF[id] || [model || id, {}];
  const make = MODELS[name] || MODELS.pistol;
  const g = make(new Builder(), opts || {});
  g.userData.id = id;
  return g;
}
