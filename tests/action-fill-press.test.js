'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const content = fs.readFileSync(path.join(root, 'extension', 'content.js'), 'utf8');
const serviceWorker = fs.readFileSync(path.join(root, 'extension', 'service-worker.js'), 'utf8');

test('fill action exposes clear commit diagnostics and sensitive value redaction', () => {
  for (const source of [content, serviceWorker]) {
    assert.match(source, /function performFill\(selector, value, options = \{\}\)/);
    assert.match(source, /options\?\.clear !== false/);
    assert.match(source, /collapse\(false\)/);
    assert.match(source, /options\?\.commit \|\| 'change'/);
    assert.match(source, /beforeinput/);
    assert.match(source, /commit === 'blur'/);
    assert.match(source, /commit === 'enter'/);
    assert.match(source, /redacted/);
    assert.match(source, /password\|passwd\|token\|secret/);
    assert.match(source, /strategyUsed/);
  }
});

test('press action reports strategy focus key code and modifier diagnostics', () => {
  for (const source of [content, serviceWorker]) {
    assert.match(source, /function performPress\(key, selector, options = \{\}\)/);
    assert.match(source, /strategyUsed:\s*options\?\.strategy \|\| 'dom_keyboard'/);
    assert.match(source, /focusBefore/);
    assert.match(source, /focusAfter/);
    assert.match(source, /modifiers/);
    assert.match(source, /altKey/);
    assert.match(source, /ctrlKey/);
    assert.match(source, /shiftKey/);
  }
});
