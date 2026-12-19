import { makeEnum } from "../../sim/core/Enum.js";

export const AppScreen = makeEnum("MainMenu", "QuickMatch", "Practice", "TournamentNew", "TournamentHub", "Portal", "Settings", "Controls", "InMatch", "Online");

/** Hash routes that open a screen directly (#quick, #portal, …). */
export const Routes = {
  menu: AppScreen.MainMenu,
  quick: AppScreen.QuickMatch,
  practice: AppScreen.Practice,
  tournament: AppScreen.TournamentHub,
  "tournament-new": AppScreen.TournamentNew,
  portal: AppScreen.Portal,
  settings: AppScreen.Settings,
  controls: AppScreen.Controls,
  online: AppScreen.Online,
};

export function routeOf(screen) {
  if (screen === AppScreen.InMatch) return "match";
  return Object.keys(Routes).find((k) => Routes[k] === screen) ?? "menu";
}
