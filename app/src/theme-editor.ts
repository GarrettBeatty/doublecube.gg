import { ask, find } from "./screen";
import { applyTheme, copyOf, currentTheme, deleteTheme, isOwn, LONGEST_NAME, MOST_OWN, ownThemes, parseColor, problemWith, saveTheme, SLOTS, THEMES, type Theme } from "./themes";

/** Shows the themes to choose from, and what can be done with the chosen one. */
export function listThemes(): void {
  const current = currentTheme();
  const own = ownThemes();
  const list = find<HTMLSelectElement>("theme");
  list.replaceChildren(...[...THEMES, ...own].map(({ id, name }) => new Option(name, id)));
  list.value = current.id;
  const edit = find<HTMLButtonElement>("edit-theme");
  edit.disabled = !isOwn(current) && own.length >= MOST_OWN;
  edit.textContent = isOwn(current) ? "Edit this theme" : edit.disabled ? `You have ${MOST_OWN} themes of your own` : "Make your own theme";
}

/** The board beside or above the editor shows every change at once. Nothing is kept until it is saved. */
export function setUpThemeEditor(closed: () => void): void {
  const editor = find<HTMLDialogElement>("editor");
  const name = find<HTMLInputElement>("theme-name");
  const remove = find("delete-theme");
  let theme: Theme;
  name.maxLength = LONGEST_NAME;

  const rows = SLOTS.map(([slot, label]) => {
    const row = document.createElement("div");
    const picker = Object.assign(document.createElement("input"), { type: "color", ariaLabel: label });
    const code = Object.assign(document.createElement("input"), { type: "text", ariaLabel: `${label}, color code`, maxLength: 7, spellcheck: false, autocomplete: "off" });
    const text = Object.assign(document.createElement("span"), { textContent: label });
    picker.addEventListener("input", () => change(picker.value));
    code.addEventListener("input", () => change(code.value));
    code.addEventListener("change", fill);
    row.append(picker, text, code);
    const change = (value: string) => {
      const color = parseColor(value);
      if (!color) return;
      theme = { ...theme, [slot]: color };
      picker.value = color;
      if (document.activeElement !== code) code.value = color;
      show();
    };
    function fill(): void {
      picker.value = theme[slot];
      code.value = theme[slot];
    }
    return { row, fill };
  });
  find("colors").append(...rows.map(({ row }) => row));

  function show(): void {
    applyTheme(theme);
    find("theme-problem").textContent = problemWith(theme);
  }

  function close(): void {
    editor.close();
    applyTheme();
    listThemes();
    closed();
  }

  find("edit-theme").addEventListener("click", () => {
    const current = currentTheme();
    theme = isOwn(current) ? current : copyOf(current);
    remove.hidden = !isOwn(current);
    name.value = theme.name;
    for (const { fill } of rows) fill();
    show();
    find<HTMLDialogElement>("options").close();
    editor.showModal();
  });
  editor.querySelector("form")!.addEventListener("submit", () => {
    saveTheme({ ...theme, name: name.value });
    close();
  });
  editor.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  find("cancel-theme").addEventListener("click", close);
  remove.addEventListener("click", () => {
    ask("Delete this theme?", "It can't be brought back.", [
      { label: "Delete", isDanger: true, act: () => { deleteTheme(theme); close(); } },
      { label: "Keep it", act: () => {} },
    ]);
  });
}
