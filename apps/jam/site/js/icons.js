const icons = {
  wave: '<path d="M2 12h4l3-7 5 14 3-7h5"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  headphones: '<path d="M3 14v-2a9 9 0 0 1 18 0v2M3 14a2 2 0 0 1 2-2h2v7H5a2 2 0 0 1-2-2zm18 0a2 2 0 0 0-2-2h-2v7h2a2 2 0 0 0 2-2z"/>',
  piano: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 11v8m6-8v8M8 5v6h2V5m4 0v6h2V5"/>',
  harp: '<path d="M5 20h15L6 4a2 2 0 0 0-2 2v12a2 2 0 0 0 1 2Zm3-13v13m4-9v9m4-5v5"/>',
  marimba: '<path d="M4 5v14m4-13v12m4-11v10m4-9v8m4-7v6M2 12h20"/>',
  drums: '<ellipse cx="12" cy="8" rx="9" ry="4"/><path d="M3 8v8c0 2 4 4 9 4s9-2 9-4V8M7 12v6m5-6v8m5-8v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m2-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2"/>',
  link: '<path d="m10 13 4-4M8 16l-1 1a3.5 3.5 0 1 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 8a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1"/>',
  record: '<circle cx="12" cy="12" r="6.5" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  play: '<path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="3"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M7 12a5 5 0 0 1 5-5m5 5a5 5 0 0 1-5 5"/>',
  metronome: '<path d="M5 20h14L15 4H9zM12 16l6-9"/>',
  midi: '<path d="M8 17h8m-4 0v4m-7-4h14v-3a7 7 0 0 0-14 0zM9 12v.1m3-1.1v.1m3 .9v.1"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};

export function icon(name) {
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || "") + '</svg>';
}

export function addIcons(root = document) {
  for (const node of root.querySelectorAll("[data-icon]")) node.innerHTML = icon(node.dataset.icon);
}
