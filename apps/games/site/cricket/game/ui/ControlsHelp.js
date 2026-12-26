// The control reference shown in matches (compact card) and from the menus (full screen).

import { ControlPreset } from "../core/GameSettings.js";
import { el } from "./Ui.js";

export const ControlsHelp = {
  /** @returns {[string, string][]} [key, action] rows */
  batting(preset) {
    switch (preset) {
      case ControlPreset.Mouse:
        return [
          ["Mouse", "Point at where you want the ball to go"],
          ["Left click", "Play the shot along the ground"],
          ["Right click", "Loft it in the air"],
          ["Space / Middle", "Block (defend)"],
          ["1 / 2 / 3", "Power: soft (placement, safest), normal, power (sixes, more edges)"],
          ["Hold Shift", "One power shot"],
          ["Q / E", "Front foot / back foot"],
          ["R", "Charge down the pitch; after the shot, call a run"],
          ["B", "Send the batters back"],
        ];
      case ControlPreset.Touch:
        return [
          ["Flick", "The way the ball should go on screen (down is straight from behind the bowler); faster hits harder"],
          ["Tap", "Block (defend)"],
          ["LOFT", "Toggle: next shot goes in the air"],
          ["FRONT / BACK", "Toggle footwork"],
          ["RUN / GO BACK", "After the shot: call each run, or turn round"],
        ];
      default:
        return [
          ["← → ↑ ↓ / WASD", "Point where the ball should go on screen: ↓ is straight from behind the bowler; ↓← etc. for diagonals"],
          ["Space / J", "Play the shot along the ground"],
          ["K", "Loft it in the air"],
          ["L", "Block (defend)"],
          ["1 / 2 / 3", "Power: soft (placement, safest), normal, power (sixes, more edges)"],
          ["Hold Shift", "One power shot"],
          ["Q / E", "Front foot / back foot"],
          ["R", "Charge down the pitch; after the shot, call a run"],
          ["B", "Send the batters back"],
        ];
    }
  },

  bowling: [
    ["Drag / WASD", "Move the yellow marker: where the ball bounces"],
    ["1 – 9 / ◀ ▶", "Choose the delivery (swing, cutter, yorker, bouncer, spin…)"],
    ["[ / ]", "Less / more swing or turn (also the slider on the bar)"],
    ["M", "More options: crease, side"],
    ["− / + (=) / wheel", "Pace down / up (km/h on the bar); above ~85% effort costs accuracy"],
    ["O", "Over / round the wicket"],
    ["Space", "Start the run-up"],
    ["Space again", "Release when the needle is in the green"],
  ],

  match: [
    ["Esc / P", "Pause: simulate over / innings / match, settings"],
    ["C", "Change camera"],
    ["F", "Field editor (when bowling)"],
    ["Tab (hold)", "Scorecard"],
    ["Space / click", "Skip the replay after a ball"],
    ["H", "Show / hide this card"],
    ["G / Sledge", "A word with the opposition, once an over"],
  ],

  battingTip:
    "Steer the aim arrow early (hold to sweep, tap to nudge), then press the shot key as the ball reaches you, not when it bounces. " +
    "The feedback after each ball tells you how many ms early or late you were.",

  bowlingTip:
    "Full and straight attacks the stumps; short balls get pulled. Mix deliveries and lengths — the AI batter reads patterns.",

  /** Key caps and actions as a definition list. */
  drawRows(rows) {
    return el("dl", { class: "keys" }, rows.map(([key, action]) => el("div", { class: "keys-row" },
      el("dt", {}, el("kbd", { class: "kcap", text: key })),
      el("dd", { text: action }))));
  },

  /** Compact in-match card. */
  drawCard(title, rows, tip) {
    return el("div", { class: "controls-card" },
      el("h2", { class: "controls-card-title", text: title }),
      ControlsHelp.drawRows(rows),
      tip ? el("p", { class: "controls-card-tip", text: tip }) : null);
  },
};
