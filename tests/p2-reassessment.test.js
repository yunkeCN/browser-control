'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const docPath = path.resolve(__dirname, '..', 'docs', 'p2-agent-task-automation-reassessment.md');

test('P2 reassessment records fixture and real workflow evidence and defers implementation', () => {
  const doc = fs.readFileSync(docPath, 'utf8');
  assert.match(doc, /Fixture validation/);
  assert.match(doc, /Real authenticated business-app validation/);
  assert.match(doc, /MARS branch-management/);
  assert.match(doc, /observe_start/);
  assert.match(doc, /observe_diff/);
  assert.match(doc, /Do not implement broad P2 automation APIs yet/);
  assert.match(doc, /P2 design phase only/);
  assert.match(doc, /find_text/);
  assert.match(doc, /click_text/);
  assert.match(doc, /fill_label/);
  assert.match(doc, /select_label/);
  assert.match(doc, /form_summary/);
  assert.match(doc, /Framework-specific AntD\/React\/Vue helpers/);
});
