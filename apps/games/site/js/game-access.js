export async function disabledGames() {
  const response = await fetch("/_api/game-access", { cache: "no-store" });
  if (!response.ok) throw new Error("Game availability is temporarily unavailable.");
  return new Set((await response.json()).disabled);
}

// An open standalone game also checks for changes, including during solo play.
const game = document.documentElement.dataset.game;
if (game) {
  let checking = false;
  const check = async () => {
    if (checking || document.hidden) return;
    checking = true;
    try {
      if ((await disabledGames()).has(game)) location.replace("/?game-unavailable=1");
    } catch { /* Try again when the server responds. */ }
    finally { checking = false; }
  };
  check();
  setInterval(check, 4000);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
}
