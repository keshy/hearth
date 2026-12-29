// Blend from an idle clip to the expression clip while the portrait speaks.
// This controls video playback only.
const MELT = 0.4; // seconds

// towards moves mix to where it should be, a little at a time.
export const towards = (mix, to, dt) => (to > mix ? Math.min(to, mix + dt / MELT) : Math.max(to, mix - dt / MELT));

export function createReel(base, act, talking) {
  let mix = 0, wantsAct = false;
  const play = (v) => v.play().catch(() => {});
  return {
    get mix() { return mix; },
    step(dt) {
      const was = mix, want = !!act && !act.error && talking();
      if (want && !wantsAct && act.paused) {
        act.currentTime = 0;
        play(act);
      }
      wantsAct = want;
      mix = towards(mix, want && act.readyState >= 2 && !act.paused ? 1 : 0, dt);
      if (act && !want && !mix && !act.paused) act.pause();
      if (mix === 1 && was < 1 && !base.paused) base.pause();
      if (mix < 1 && was === 1 && base.paused && !base.error) play(base);
    },
  };
}
