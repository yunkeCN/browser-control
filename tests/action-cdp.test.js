'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const serviceWorker = fs.readFileSync(path.join(root, 'extension', 'service-worker.js'), 'utf8');

test('cdp_mouse and cdp_keyboard strategies use Chrome debugger input dispatch', () => {
  assert.match(serviceWorker, /async function performCdpMouseClick/);
  assert.match(serviceWorker, /Input\.dispatchMouseEvent/);
  assert.match(serviceWorker, /type:\s*'mousePressed'/);
  assert.match(serviceWorker, /type:\s*'mouseReleased'/);
  assert.match(serviceWorker, /async function performCdpKeyboardPress/);
  assert.match(serviceWorker, /Input\.dispatchKeyEvent/);
  assert.match(serviceWorker, /type:\s*'keyDown'/);
  assert.match(serviceWorker, /type:\s*'keyUp'/);
});

test('CDP action debugger reuses network capture ownership and only detaches temporary action leases', () => {
  assert.match(serviceWorker, /function findNetworkDebuggerCapture/);
  assert.match(serviceWorker, /owner:\s*'network_capture'/);
  assert.match(serviceWorker, /temporary:\s*false/);
  assert.match(serviceWorker, /will not detach it after the action/);
  assert.match(serviceWorker, /if \(!lease\?\.temporary \|\| !lease\.debuggee\) return null/);
  assert.match(serviceWorker, /temporary:\s*true/);
});

test('auto action strategies fall back visibly while explicit CDP strategies return recoverable errors', () => {
  assert.match(serviceWorker, /cdp_mouse unavailable in auto mode; fell back to dom_pointer/);
  assert.match(serviceWorker, /strategy === 'cdp_mouse'\) return cdpResult/);
  assert.match(serviceWorker, /cdp_keyboard unavailable in auto mode; fell back to dom_keyboard/);
  assert.match(serviceWorker, /strategy === 'cdp_keyboard'\) return cdpResult/);
  assert.match(serviceWorker, /recoverable:\s*true/);
});

test('find_tab accepts documented Includes aliases and legacy Contains aliases', () => {
  assert.match(serviceWorker, /const urlNeedle = query\.urlIncludes \|\| query\.urlContains/);
  assert.match(serviceWorker, /const titleNeedle = query\.titleIncludes \|\| query\.titleContains/);
  assert.match(serviceWorker, /query\.active !== undefined/);
});
