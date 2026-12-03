import { test } from 'node:test';
import assert from 'node:assert/strict';

class Node extends EventTarget {
  constructor() {
    super(); this.value = ""; this.hidden = false; this.children = [];
    this.dataset = {}; this._text = ""; this.selectionStart = this.selectionEnd = 0;
    this.style = { setProperty: (key, value) => { this.style[key] = value; } };
  }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
  set textContent(value) { this._text = String(value); this.children.length = 0; }
  append(child) { child.parent = this; this.children.push(child); }
  remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  replaceChildren() { this.children.length = 0; }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0]; }
  get lastElementChild() { return this.children.at(-1); }
  setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
  focus() { globalThis.document.activeElement = this; }
  showModal() { this.open = true; }
}

test('terminal form, touch shortcuts, history, persistence and settings', async () => {
  const ids = new Map();
  const get = (id) => { if (!ids.has(id)) ids.set(id, new Node()); return ids.get(id); };
  const shortcuts = ['tab', 'up', 'down', 'cancel', 'clear'].map(key => {
    const button = new Node(); button.dataset.key = key; return button;
  });
  const quickHelp = new Node(); quickHelp.dataset.example = 'help';
  globalThis.document = {
    documentElement: new Node(),
    getElementById: get,
    createElement: () => new Node(),
    querySelector: get,
    querySelectorAll: (sel) => sel === '[data-key]' ? shortcuts : sel === '[data-example]' ? [quickHelp] : [...shortcuts, quickHelp],
  };
  const saved = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  } });
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  await import('../public/app.mjs');
  const click = node => node.dispatchEvent(new Event('click'));
  const setCommand = line => {
    get('command').value = line;
    get('command').setSelectionRange(line.length, line.length);
    get('command').dispatchEvent(new Event('input'));
  };
  const submit = line => {
    setCommand(line);
    get('command-form').dispatchEvent(new Event('submit'));
  };
  assert.equal(get('path').textContent, '~');
  submit('mkdir samples && cd samples');
  assert.equal(get('path').textContent, '~/samples');
  submit('echo "<b>literal</b>" > output.txt');
  setCommand('cat out');
  click(shortcuts[0]);
  assert.equal(get('command').value, 'cat output.txt ');
  get('command-form').dispatchEvent(new Event('submit'));
  const output = get('output');
  assert.equal(output.lastElementChild.children.at(-1).textContent, '<b>literal</b>\n');
  assert.equal(output.lastElementChild.children.at(-1).children.length, 0);
  setCommand('echo draft');
  click(shortcuts[1]);
  assert.equal(get('command').value, 'cat output.txt');
  click(shortcuts[2]);
  assert.equal(get('command').value, 'echo draft');
  click(shortcuts[3]);
  assert.equal(get('command').value, '');
  assert.match(output.lastElementChild.textContent, /echo draft\^C/);
  click(shortcuts[4]);
  assert.equal(output.childElementCount, 0);
  click(quickHelp);
  assert.match(output.lastElementChild.children.at(-1).textContent, /^help /);
  click(get('open-settings'));
  assert.equal(get('settings-dialog').open, true);
  get('theme').value = 'paper';
  get('theme').dispatchEvent(new Event('change'));
  get('font-size').value = '19';
  get('font-size').dispatchEvent(new Event('input'));
  assert.equal(document.documentElement.dataset.theme, 'paper');
  assert.equal(document.documentElement.style['--font'], '19px');
  assert.deepEqual(JSON.parse(saved.get('zerno.settings.v1')), { theme: 'paper', font: 19 });
  assert.match(JSON.stringify(JSON.parse(saved.get('zerno.shell.v1'))), /output.txt/);
  await import('../public/app.mjs?reload');
  assert.equal(get('path').textContent, '~/samples');
});
