// The sim is right-handed (+X = off side for a right-hander, +Z toward the striker). Unity is
// left-handed, so X flips; looking from the bowler's end the off side then sits on screen-left.

import { v3, Color, Mathf } from "./Unity.js";
import { Vec3 } from "../../sim/core/Vec3.js";

export const Conv = {
  toUnity: (v) => v3(-v.x, v.y, v.z),
  toSim: (v) => new Vec3(-v.x, v.y, v.z),

  hex(hex, fallback = null) {
    return Color.parse(hex) || fallback || Color.magenta;
  },

  skin(tone) {
    const light = new Color(0.96, 0.80, 0.69);
    const dark = new Color(0.30, 0.19, 0.12);
    return Color.lerp(light, dark, Mathf.clamp01(tone));
  },
};
