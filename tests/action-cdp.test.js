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

test('find_tab accepts only current Includes filters for new-project protocol clarity', () => {
  assert.match(serviceWorker, /const urlNeedle = query\.urlIncludes/);
  assert.match(serviceWorker, /const titleNeedle = query\.titleIncludes/);
  assert.doesNotMatch(serviceWorker, /urlContains|titleContains/);
  assert.match(serviceWorker, /query\.active !== undefined/);
});

test('navigate preserves early network capture but returns final metadata diagnostics', () => {
  assert.match(serviceWorker, /chrome\.tabs\.create\(\{\s*url:\s*'about:blank'/);
  assert.match(serviceWorker, /ensureNetworkCapture\(session,\s*\{\s*tabId:\s*tab\.id,\s*auto:\s*true\s*\}\)/);
  assert.match(serviceWorker, /tab = await updateTabAndWaitForLoad\(tab\.id/);
  assert.match(serviceWorker, /function isNavigationCompletionCandidate/);
  assert.match(serviceWorker, /currentUrl === 'about:blank'/);
  assert.doesNotMatch(serviceWorker, /current\.origin === expected\.origin/);
  assert.match(serviceWorker, /const latestTab = tab\.tab \|\| tab/);
  assert.match(serviceWorker, /navigationComplete:\s*tab\.complete/);
  assert.match(serviceWorker, /warnings/);
  assert.match(serviceWorker, /finish\(\{\s*complete:\s*false,\s*timedOut:\s*true/);
  assert.match(serviceWorker, /url:\s*latestTab\.url \|\| url/);
});

test('navigate load wait arms tab update listener before issuing navigation', () => {
  const helperStart = serviceWorker.indexOf('async function updateTabAndWaitForLoad');
  assert.notEqual(helperStart, -1);
  const helper = serviceWorker.slice(helperStart, serviceWorker.indexOf('function broadcastStatus', helperStart));
  assert.ok(helper.indexOf('chrome.tabs.onUpdated.addListener(listener)') < helper.indexOf('await chrome.tabs.update(tabId, updateProperties)'));
  assert.match(helper, /previousUrl/);
  assert.match(helper, /sawLoading/);
  assert.match(serviceWorker, /if \(sawLoading\) return true/);
  assert.match(serviceWorker, /if \(currentUrl !== previousUrl\) return true/);
});

test('extension announces runtime metadata and browser-side capabilities', () => {
  assert.match(serviceWorker, /const EXTENSION_CAPABILITIES = \[/);
  assert.match(serviceWorker, /'navigateFinalMetadata'/);
  assert.match(serviceWorker, /'observe_start'/);
  assert.match(serviceWorker, /'observe_diff'/);
  assert.match(serviceWorker, /async function getExtensionRuntimeMetadata/);
  assert.match(serviceWorker, /extensionRuntimeMetadata/);
  assert.match(serviceWorker, /browser-control-build\.json/);
  assert.match(serviceWorker, /type:\s*'hello'/);
  assert.match(serviceWorker, /sendExtensionHello\(\)/);
});
