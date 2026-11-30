// API access page: add and remove app rows on a key, show what each app
// shares, and keep an app from being picked twice for the same key.
for (const list of document.querySelectorAll("[data-grants]")) {
  const form = list.closest("form");
  const rows = () => [...list.querySelectorAll(".grant-row")];

  const refresh = () => {
    const picked = rows().map((r) => r.querySelector("select").value).filter(Boolean);
    for (const row of rows()) {
      const sel = row.querySelector("select");
      for (const opt of sel.options) opt.disabled = !!opt.value && opt.value !== sel.value && picked.includes(opt.value);
      row.querySelector("[data-offers-for]").textContent = sel.selectedOptions[0]?.dataset.offers || "";
      row.querySelector("[data-remove-grant]").hidden = rows().length === 1;
    }
  };

  form.querySelector("[data-add-grant]").addEventListener("click", () => {
    const row = rows()[0].cloneNode(true);
    row.querySelector("select").value = "";
    list.append(row);
    refresh();
    row.querySelector("select").focus();
  });
  list.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-grant]");
    if (!btn || rows().length === 1) return;
    btn.closest(".grant-row").remove();
    refresh();
  });
  list.addEventListener("change", refresh);
  form.addEventListener("submit", (e) => {
    if (!rows().some((r) => r.querySelector("select").value)) {
      e.preventDefault();
      rows()[0].querySelector("select").focus();
    }
  });
  refresh();
}
