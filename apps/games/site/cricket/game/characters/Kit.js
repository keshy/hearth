// Kit colours and proportions for players and umpires.

import { Color } from "../core/Unity.js";
import { Conv } from "../core/Conv.js";
import { makeEnum } from "../../sim/core/Enum.js";

export const Headwear = makeEnum("None", "Helmet", "Cap", "SunHat", "UmpireHat");

export const Competition = makeEnum("International", "Franchise", "TestCricket");

const clear = () => new Color(0, 0, 0, 0);

/**
 * C# struct: copy with clone() before mutating a shared one. `number` and `name` are web
 * additions (shirt number and name printed on the back; 0 / "" for none).
 */
export class KitLook {
  constructor(init = {}) {
    this.shirt = clear();
    this.trousers = clear();
    this.trim = clear();
    this.helmet = clear();
    this.pads = clear();
    this.skin = clear();
    this.shoes = clear();
    this.hair = clear();
    this.head = Headwear.None;
    this.hasPads = false;
    this.gloves = false;
    this.keeperGloves = false;
    this.bat = false;
    this.height = 0;
    this.build = 0;
    this.number = 0;
    this.name = "";
    Object.assign(this, init);
  }

  clone() {
    const k = new KitLook(this);
    for (const f of ["shirt", "trousers", "trim", "helmet", "pads", "skin", "shoes", "hair"]) k[f] = this[f].clone();
    return k;
  }
}

function hairColor(hair) {
  switch (((hair % 5) + 5) % 5) {
    case 0: return new Color(0.05, 0.045, 0.04);
    case 1: return new Color(0.16, 0.1, 0.06);
    case 2: return new Color(0.3, 0.2, 0.12);
    case 3: return new Color(0.09, 0.07, 0.06);
    default: return new Color(0.42, 0.4, 0.38);
  }
}

export const Kit = {
  forPlayer(p, team, test, head, batting, keeper) {
    const colors = test ? team.kits.test : team.kits.limited;
    const shirt = Conv.hex(colors.primary, Color.white);
    const trousers = test ? Conv.hex("#F2F0E6") : Conv.hex(colors.secondary, shirt).mul(0.85);
    const pads = Conv.hex(colors.pads, Color.white);
    const appearance = p?.appearance ?? { bodyType: 0, head: 0, skinTone: 0.5, hair: 0, facialHair: 0, helmet: true };
    return new KitLook({
      shirt,
      trousers,
      trim: Conv.hex(colors.trim, Color.black),
      helmet: Conv.hex(colors.helmet, new Color(0.1, 0.12, 0.35)),
      pads: test ? Color.white : pads,
      skin: Conv.skin(appearance.skinTone),
      hair: hairColor(appearance.hair),
      shoes: Color.white,
      head,
      hasPads: batting || keeper,
      gloves: batting,
      keeperGloves: keeper,
      bat: batting,
      height: 1.72 + 0.06 * appearance.bodyType,
      build: 0.92 + 0.05 * (appearance.bodyType % 3),
      number: p?.shirtNumber ?? 0,
      name: (p?.lastName || p?.displayName || "").toUpperCase(),
    });
  },

  /**
   * Umpire uniforms follow the competition: franchise leagues use a bold league shirt, ICC events a
   * light-blue shirt with dark trousers, Test cricket a cream shirt with a wide-brim hat.
   */
  umpire(comp, skinTone) {
    const look = new KitLook({
      skin: Conv.skin(skinTone),
      hair: new Color(0.12, 0.1, 0.09),
      shoes: new Color(0.1, 0.1, 0.1),
      height: 1.76,
      build: 1.05,
    });
    switch (comp) {
      case Competition.Franchise:
        look.shirt = new Color(0.95, 0.45, 0.1);
        look.trousers = new Color(0.08, 0.08, 0.1);
        look.trim = Color.black;
        look.head = Headwear.Cap;
        look.helmet = new Color(0.08, 0.08, 0.1);
        break;
      case Competition.TestCricket:
        look.shirt = new Color(0.93, 0.9, 0.8);
        look.trousers = new Color(0.12, 0.12, 0.16);
        look.trim = new Color(0.2, 0.2, 0.3);
        look.head = Headwear.UmpireHat;
        look.helmet = new Color(0.9, 0.88, 0.8);
        break;
      default:
        look.shirt = new Color(0.55, 0.75, 0.92);
        look.trousers = new Color(0.1, 0.12, 0.2);
        look.trim = new Color(0.1, 0.12, 0.2);
        look.head = Headwear.UmpireHat;
        look.helmet = new Color(0.1, 0.12, 0.2);
        break;
    }
    return look;
  },
};
