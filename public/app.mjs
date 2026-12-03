import { TerminalEngine } from "./engine.mjs";

const byId = (id) => document.getElementById(id);
const command = byId("command");
const form = byId("command-form");
const screen = byId("screen");
const output = byId("output");
const prompt = byId("prompt");
const path = byId("path");
const dialog = byId("settings-dialog");
const completion = byId("completion");
const status = byId("storage-status");
const theme = byId("theme");
const font = byId("font-size");
const fontValue = byId("font-value");
const storageKey = "zerno.shell.v1";
const settingsKey = "zerno.settings.v1";

function read(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null"); }
  catch {
    status.textContent = "Не удалось прочитать сохранение";
    return null;
  }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { status.textContent = "Изменения не сохраняются"; return false; }
  return true;
}
let engine;
try { engine = new TerminalEngine({ state: read(storageKey) }); }
catch {
  engine = new TerminalEngine();
  status.textContent = "Сеанс начат заново";
}

let historyIndex = null;
let historyDraft = "";
let frame = 0;
function focusInput() {
  command.focus({ preventScroll: true });
}
function updatePrompt() {
  const home = engine.home ?? "/home/guest";
  const cwd = engine.cwd ?? home;
  const short = cwd === home ? "~" : cwd.startsWith(home + "/") ? "~" + cwd.slice(home.length) : cwd;
  prompt.textContent = "zerno:" + short + "$";
  prompt.title = cwd;
  path.textContent = short;
  path.title = cwd;
}
function scrollToBottom() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => { screen.scrollTop = screen.scrollHeight; });
}
function entry(label, text = "", error = false) {
  const row = document.createElement("div");
  row.className = "entry";
  const echo = document.createElement("div");
  echo.className = "echo";
  echo.textContent = label;
  if (label) row.append(echo);
  if (text) {
    const pre = document.createElement("pre");
    if (error) pre.className = "err";
    pre.textContent = String(text).slice(0, 160000);
    row.append(pre);
  }
  output.append(row);
  if (output.childElementCount > 250) output.firstElementChild.remove();
  scrollToBottom();
}
function clearScreen() {
  document.querySelector(".welcome").hidden = true;
  output.replaceChildren();
  screen.scrollTop = 0;
}
function showCompletion(text = "") {
  completion.textContent = text;
  completion.hidden = !text;
}
function submit(line) {
  showCompletion();
  if (!line.trim()) return;
  const label = prompt.textContent + " " + line;
  let result;
  try { result = engine.execute(line); }
  catch { result = { text: "Не удалось выполнить команду.", error: true }; }
  if (result?.clear) {
    clearScreen();
    if (result.text) entry("", result.text, result.error);
  } else entry(label, result?.text, result?.error);
  historyIndex = null;
  historyDraft = "";
  updatePrompt();
  save(storageKey, engine.serialize());
}
function moveHistory(delta) {
  const lines = engine.history;
  showCompletion();
  if (!Array.isArray(lines) || !lines.length) return;
  if (historyIndex === null) {
    if (delta === 1) return;
    historyDraft = command.value;
    historyIndex = lines.length;
  }
  historyIndex = Math.min(lines.length, Math.max(0, historyIndex + delta));
  command.value = historyIndex === lines.length ? historyDraft : lines[historyIndex];
  command.setSelectionRange(command.value.length, command.value.length);
}
function complete() {
  const cursor = command.selectionStart ?? command.value.length;
  const end = command.selectionEnd ?? cursor;
  const input = command.value.slice(0, cursor);
  const result = engine.complete(input);
  if (!result) return;
  const { value: replacement, matches: candidates } = result;
  if (replacement !== input) {
    command.value = replacement + command.value.slice(end);
    command.setSelectionRange(replacement.length, replacement.length);
    historyIndex = null;
  }
  showCompletion(candidates.length > 1 ? candidates.slice(0, 30).join("   ") : "");
}
function cancel() {
  entry(prompt.textContent + " " + command.value + "^C");
  command.value = "";
  historyIndex = null;
  historyDraft = "";
  showCompletion();
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const line = command.value;
  command.value = "";
  submit(line);
  focusInput();
});
const shortcuts = { tab: complete, up: () => moveHistory(-1), down: () => moveHistory(1), cancel, clear: clearScreen };
for (const button of document.querySelectorAll("[data-key], [data-example], .run")) {
  button.addEventListener("pointerdown", (event) => {
    if (document.activeElement === command) event.preventDefault();
  });
}
for (const button of document.querySelectorAll("[data-key]")) {
  button.addEventListener("click", () => {
    focusInput();
    shortcuts[button.dataset.key]();
  });
}
for (const button of document.querySelectorAll("[data-example]")) {
  button.addEventListener("click", () => {
    submit(button.dataset.example);
    focusInput();
  });
}
command.addEventListener("keydown", (event) => {
  if (event.isComposing || event.altKey || event.metaKey) return;
  let action;
  if (event.ctrlKey && event.key.toLowerCase() === "c" && command.selectionStart === command.selectionEnd) action = cancel;
  else if (event.ctrlKey && event.key.toLowerCase() === "l") action = clearScreen;
  else if (!event.ctrlKey && event.key === "Tab" && !event.shiftKey && command.value) action = complete;
  else if (!event.ctrlKey && event.key === "ArrowUp") action = shortcuts.up;
  else if (!event.ctrlKey && event.key === "ArrowDown") action = shortcuts.down;
  if (action) { event.preventDefault(); action(); }
});
command.addEventListener("input", () => { historyIndex = null; showCompletion(); });
byId("open-settings").addEventListener("click", () => dialog.showModal());

const colors = { ember: "#10100e", phosphor: "#08160c", midnight: "#0c1323", paper: "#ede9db" };
const saved = read(settingsKey);
theme.value = Object.hasOwn(colors, saved?.theme) ? saved.theme : "ember";
font.value = Number.isInteger(saved?.font) && saved.font >= 14 && saved.font <= 22 ? saved.font : 16;
function updateSettings(persist = false) {
  const selected = theme.value;
  const size = Number(font.value);
  document.documentElement.dataset.theme = selected;
  document.documentElement.style.setProperty("--font", size + "px");
  document.querySelector('meta[name="theme-color"]').content = colors[selected];
  fontValue.value = size;
  if (persist) save(settingsKey, { theme: selected, font: size });
}
theme.addEventListener("change", () => updateSettings(true));
font.addEventListener("input", () => updateSettings(true));
updateSettings();
updatePrompt();
