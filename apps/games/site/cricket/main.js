// Boot (GameBootstrap): start the engine, load the game modules, then hand over to GameApp.

import { Engine } from "./game/core/Engine.js";

const canvas = document.getElementById("stage");
const ui = document.getElementById("ui");
ui.innerHTML = '<div class="boot"><div class="boot-title">Cricket</div><div class="boot-bar"><span></span></div></div>';

function fail(msg, detail) {
  ui.hidden = false;
  ui.innerHTML = "";
  const box = document.createElement("div");
  box.className = "boot boot-error";
  box.innerHTML = '<div class="boot-title">Cricket</div><p></p><p class="muted"></p><a class="btn" href="../">← Game Room</a>';
  box.querySelector("p").textContent = msg;
  box.querySelector(".muted").textContent = detail || "";
  ui.append(box);
}

async function boot() {
  let webgl = true;
  try {
    Engine.init(canvas);
  } catch (e) {
    console.error("WebGL unavailable", e);
    webgl = false;
  }

  let GameApp, RosterStore;
  try {
    ({ GameApp } = await import("./game/core/GameApp.js"));
    ({ RosterStore } = await import("./game/core/RosterStore.js"));
  } catch (e) {
    console.error(e);
    fail("The game couldn't load.", e.message);
    return;
  }
  await Promise.all([GameApp.loadModules(), RosterStore.hasUserRoster ? null : RosterStore.fetchPack()]);
  try {
    const app = new GameApp(ui, { webgl });
    app.start();
    window.cricket = app;
  } catch (e) {
    console.error(e);
    fail("The game couldn't start.", e.message);
  }
}

boot();
