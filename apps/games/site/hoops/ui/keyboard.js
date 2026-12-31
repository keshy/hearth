export const KEYBOARD_ACTIONS = [
  ["up", "Move up", "KeyW"],
  ["down", "Move down", "KeyS"],
  ["left", "Move left", "KeyA"],
  ["right", "Move right", "KeyD"],
  ["pass", "Pass / Steal", "KeyJ"],
  ["shoot", "Shoot / Block", "KeyK"],
  ["cross", "Crossover / Switch player", "KeyL"],
  ["sprint", "Sprint", "ShiftLeft"],
  ["pause", "Pause", "KeyP"],
];

export const FIXED_KEYS = new Map([
  ["ArrowUp", "up"], ["ArrowDown", "down"], ["ArrowLeft", "left"], ["ArrowRight", "right"],
  ["Enter", "ok"], ["NumpadEnter", "ok"], ["Escape", "pause"], ["BrowserBack", "pause"], ["GoBack", "pause"],
]);

// Keep the alternate keys people already use. A custom primary binding takes precedence over an alternate.
export const ALTERNATE_KEYS = new Map([
  ["Space", "shoot"], ["ShiftRight", "sprint"], ["KeyE", "pass"], ["KeyF", "cross"],
  ["KeyI", "steal"], ["KeyQ", "steal"], ["KeyC", "change"],
]);

const OTHER_KEYS = {
  Space: "Space", ShiftLeft: "Left Shift", ShiftRight: "Right Shift",
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
  Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
};

const assignable = (code) => typeof code === "string" &&
  (/^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code) || Object.hasOwn(OTHER_KEYS, code));

export function keyboardCode(event) {
  if (event.code && event.code !== "Unidentified") return event.code;
  if (/^[a-z]$/i.test(event.key)) return `Key${event.key.toUpperCase()}`;
  if (/^[0-9]$/.test(event.key)) return `Digit${event.key}`;
  return event.key === " " ? "Space" : event.key;
}

export function keyLabel(code) {
  if (Object.hasOwn(OTHER_KEYS, code)) return OTHER_KEYS[code];
  if (code.startsWith("Numpad") && code !== "NumpadEnter") return `Number pad ${code.slice(6)}`;
  return code.replace(/^(Key|Digit)/, "").replace(/^Arrow/, "Arrow ");
}

export function keyboardBindings(saved) {
  const keys = Object.fromEntries(KEYBOARD_ACTIONS.map(([action, , fallback]) => [action, fallback]));
  const used = new Set();
  for (const [action] of KEYBOARD_ACTIONS) {
    const code = saved?.[action];
    if (assignable(code)) keys[action] = code;
    if (used.has(keys[action])) return keyboardBindings();
    used.add(keys[action]);
  }
  return keys;
}

export function bindingProblem(bindings, action, code) {
  if (FIXED_KEYS.has(code)) return `${keyLabel(code)} is reserved for navigation or TV controls.`;
  if (!assignable(code)) return "Choose a letter, number, punctuation, Space or Shift.";
  const conflict = KEYBOARD_ACTIONS.find(([other]) => other !== action && bindings[other] === code);
  return conflict ? `${keyLabel(code)} is assigned to ${conflict[1]}. Choose another key.` : "";
}
