// Browser Control — Content Script
// Injected into every page to provide DOM manipulation APIs.
// Communicates with the service worker via chrome.runtime messaging.

// Listen for commands from the service worker (relayed from daemon)
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'ping') {
    sendResponse({ ok: true, url: window.location.href });
    return true;
  }

  if (msg.type === 'exec') {
    handleExec(msg.action, msg.args)
      .then(result => sendResponse({ data: result }))
      .catch(err => sendResponse({ error: err.message }));
    return true; // keep channel open for async
  }
});

async function handleExec(action, args) {
  switch (action) {
    case 'getSnapshot':
      return getAccessibilitySnapshot(args?.maxDepth);
    case 'click':
      return performClick(args?.selector);
    case 'fill':
      return performFill(args?.selector, args?.value);
    case 'press':
      return performPress(args?.key, args?.selector);
    case 'selectOption':
    case 'select_option':
      return performSelectOption(args?.selector, args?.value);
    case 'setChecked':
    case 'set_checked':
      return performSetChecked(args?.selector, args?.checked);
    case 'waitFor':
    case 'wait_for':
      return performWaitFor(args);
    case 'upload':
      return performUpload(args?.selector, args?.files || []);
    case 'evaluate':
      return performEvaluate(args?.code);
    case 'getDomSnapshot':
      return getDomSnapshot();
    case 'scrollTo':
      return scrollToElement(args?.selector);
    default:
      throw new Error(`Unknown content action: ${action}`);
  }
}

// ─── Accessibility Tree Snapshot ─────────────────────────────────────

function getAccessibilitySnapshot(maxDepth = 20) {
  const elements = [];
  let counter = 0;

  function walk(node, depth) {
    if (depth > maxDepth) return;
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node;
    const tag = el.tagName.toLowerCase();
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);

    // Skip invisible elements
    if (style.display === 'none' || style.visibility === 'hidden') return;
    if (rect.width === 0 && rect.height === 0 && tag !== 'input') return;

    const id = `@e${++counter}`;

    // Tag element for @e reference lookups
    el.setAttribute('data-agent-id', id);

    const element = {
      id,
      tag,
      role: getRole(el),
      name: getAccessibleName(el),
      visibleText: getVisibleText(el),
      boundingBox: {
        x: Math.round(rect.x + window.scrollX),
        y: Math.round(rect.y + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      },
      cssSelector: buildCssSelector(el),
      testId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || null,
      href: el.getAttribute('href') || null,
      enabled: !(el.disabled || el.getAttribute('aria-disabled') === 'true'),
      visible: true,
      attributes: {
        type: el.getAttribute('type') || null,
        value: (el.value || '').substring(0, 200) || null,
        checked: el.checked || null,
        placeholder: el.getAttribute('placeholder') || null,
        alt: el.getAttribute('alt') || null
      }
    };

    elements.push(element);

    // Walk children
    for (const child of el.children) {
      walk(child, depth + 1);
    }
  }

  walk(document.body, 0);

  return {
    elements,
    url: window.location.href,
    title: document.title,
    totalElements: elements.length
  };
}

function getRole(el) {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;

  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  const roleMap = {
    a: 'link', button: 'button',
    input: type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' :
           type === 'submit' || type === 'button' ? 'button' : 'textbox',
    select: 'combobox', textarea: 'textbox', img: 'img',
    h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading',
    h5: 'heading', h6: 'heading', nav: 'navigation', main: 'main',
    form: 'form', table: 'table', li: 'listitem',
    ul: 'list', ol: 'list', video: 'video', audio: 'audio',
    dialog: 'dialog', details: 'group', summary: 'button',
    hr: 'separator', header: 'banner', footer: 'contentinfo'
  };
  return roleMap[tag] || 'generic';
}

function getAccessibleName(el) {
  return el.getAttribute('aria-label') ||
         el.getAttribute('aria-labelledby') ||
         el.getAttribute('title') ||
         el.getAttribute('alt') ||
         el.getAttribute('placeholder') ||
         el.getAttribute('name') ||
         '';
}

function getVisibleText(el) {
  if (['input', 'textarea'].includes(el.tagName.toLowerCase())) {
    return el.value || el.placeholder || '';
  }
  if (el.tagName.toLowerCase() === 'img') return el.alt || '';
  if (el.tagName.toLowerCase() === 'select') {
    return el.options[el.selectedIndex]?.text || '';
  }
  // For containers, get direct text only (first level)
  const directText = [];
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      directText.push(child.textContent);
    }
  }
  const text = directText.join(' ').trim();
  if (text) return text.substring(0, 200);
  // Fallback to innerText for leaf elements
  if (!el.children.length) {
    return (el.innerText || el.textContent || '').trim().substring(0, 200);
  }
  return '';
}

function buildCssSelector(el) {
  if (el.id) return `#${CSS.escape(el.id)}`;

  const tag = el.tagName.toLowerCase();
  const classes = (typeof el.className === 'string')
    ? el.className.trim().split(/\s+/).filter(c => c && !c.match(/^\d/)).slice(0, 2)
    : [];

  if (classes.length > 0) {
    return `${tag}.${classes.map(c => CSS.escape(c)).join('.')}`;
  }

  // Use nth-child for elements without good identifiers
  if (el.parentElement) {
    const siblings = [...el.parentElement.children].filter(c => c.tagName === el.tagName);
    if (siblings.length > 1 && siblings.includes(el)) {
      const index = siblings.indexOf(el) + 1;
      return `${tag}:nth-of-type(${index})`;
    }
  }

  return tag;
}

// ─── DOM Snapshot (Playwright-style) ──────────────────────────────────

function getDomSnapshot() {
  const serializer = new XMLSerializer();

  function cleanElement(el) {
    const clone = el.cloneNode(false);
    // Only keep semantic attributes
    const keepAttrs = ['id', 'class', 'type', 'name', 'value', 'placeholder',
      'href', 'src', 'alt', 'title', 'aria-label', 'aria-role', 'role',
      'data-testid', 'data-test-id', 'checked', 'disabled', 'selected',
      'for', 'target', 'rel', 'action', 'method'];
    for (const attr of el.attributes || []) {
      if (!keepAttrs.includes(attr.name) && !attr.name.startsWith('data-')) {
        clone.removeAttribute(attr.name);
      }
    }
    return clone;
  }

  function snapshot(node, depth = 0) {
    if (depth > 50) return '';
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent.trim();
      return t ? `"${t.substring(0, 200)}"` : '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    const cleaned = cleanElement(node);
    const attrs = [...cleaned.attributes].map(a => `${a.name}="${a.value}"`).join(' ');

    const children = [];
    for (const child of node.childNodes) {
      children.push(snapshot(child, depth + 1));
    }

    const inner = children.filter(Boolean).join(' ');
    if (['br', 'hr', 'img', 'input', 'meta', 'link'].includes(tag)) {
      return `<${tag}${attrs ? ' ' + attrs : ''}/>`;
    }
    return `<${tag}${attrs ? ' ' + attrs : ''}>${inner}</${tag}>`;
  }

  return snapshot(document.body);
}

// ─── Element interaction functions ────────────────────────────────────

function findElement(selector) {
  // @e reference
  if (selector.startsWith('@e')) {
    return document.querySelector(`[data-agent-id="${selector}"]`);
  }
  // CSS selector
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function performClick(selector) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };

  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });

  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  // Dispatch pointer events
  ['pointerover', 'pointerdown', 'pointerup'].forEach(eventType => {
    el.dispatchEvent(new PointerEvent(eventType, {
      bubbles: true, cancelable: true, view: window,
      clientX: cx, clientY: cy, button: 0, pointerId: 1
    }));
  });

  // Dispatch mouse events
  ['mouseover', 'mousedown', 'mouseup', 'click'].forEach(eventType => {
    el.dispatchEvent(new MouseEvent(eventType, {
      bubbles: true, cancelable: true, view: window,
      clientX: cx, clientY: cy, button: 0
    }));
  });

  // Focus event
  el.dispatchEvent(new FocusEvent('focus', { bubbles: true, cancelable: true }));

  // Native click for links and form elements
  if (typeof el.click === 'function') {
    el.click();
  }

  return { clicked: true, selector, tag: el.tagName.toLowerCase() };
}

function performFill(selector, value) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };

  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  el.focus();

  const tag = el.tagName.toLowerCase();
  const isContentEditable = el.isContentEditable ||
    el.getAttribute('contenteditable') === 'true';

  if (isContentEditable) {
    // Rich text editor
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);

    if (document.execCommand) {
      document.execCommand('insertText', false, value);
    } else {
      // Modern approach
      const textNode = document.createTextNode(value);
      el.textContent = '';
      el.appendChild(textNode);
    }

    el.dispatchEvent(new InputEvent('input', {
      bubbles: true, cancelable: true, inputType: 'insertText', data: value
    }));
    return { mode: 'contenteditable', selector };
  }

  if (tag === 'input' || tag === 'textarea') {
    // Use both native setter and event for framework compatibility
    const proto = tag === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value');

    // Clear first, then set
    if (nativeSetter?.set) {
      nativeSetter.set.call(el, '');
      nativeSetter.set.call(el, value);
    } else {
      el.value = '';
      el.value = value;
    }

    el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    return { mode: 'value', selector };
  }

  if (tag === 'select') {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    return { mode: 'select', selector };
  }

  // Fallback
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  return { mode: 'value', selector };
}

function performPress(key, selector) {
  if (!key) return { error: 'key is required for press' };
  const target = selector ? findElement(selector) : document.activeElement || document.body;
  if (!target) return { error: selector ? `Element not found: ${selector}` : 'No focused element' };
  target.focus?.();
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  for (const eventType of ['keydown', 'keypress', 'keyup']) {
    target.dispatchEvent(new KeyboardEvent(eventType, {
      key,
      code,
      bubbles: true,
      cancelable: true
    }));
  }
  return { pressed: true, key, selector: selector || null, tag: target.tagName?.toLowerCase() || null };
}

function performSelectOption(selector, value) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  if (el.tagName.toLowerCase() !== 'select') return { error: `Element is not a select: ${selector}` };
  const values = Array.isArray(value) ? value.map(String) : [String(value)];
  let matched = 0;
  for (const option of el.options) {
    const selected = values.includes(option.value) || values.includes(option.text);
    option.selected = el.multiple ? selected : selected && matched === 0;
    if (selected) matched += 1;
  }
  if (matched === 0) return { error: `No option matched: ${values.join(', ')}` };
  el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  return { selected: true, selector, value: Array.from(el.selectedOptions).map(o => o.value) };
}

function performSetChecked(selector, checked) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  if (!['checkbox', 'radio'].includes((el.type || '').toLowerCase())) return { error: `Element is not checkable: ${selector}` };
  if (el.checked !== checked) {
    el.click();
    if (el.checked !== checked) el.checked = checked;
  }
  el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  return { checked: el.checked, selector };
}

function performWaitFor(options) {
  const { selector, state = 'visible', timeoutMs = 5000, expression } = options || {};
  const started = Date.now();
  function visible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  }
  function condition() {
    if (expression) return Boolean(new Function(`return (${expression});`)());
    const el = selector ? findElement(selector) : null;
    if (state === 'attached') return Boolean(el);
    if (state === 'hidden' || state === 'detached') return !visible(el);
    return visible(el);
  }
  return new Promise((resolve) => {
    const tick = () => {
      try {
        if (condition()) return resolve({ waited: true, selector: selector || null, state, durationMs: Date.now() - started });
      } catch (err) {
        return resolve({ error: err.message });
      }
      if (Date.now() - started >= timeoutMs) return resolve({ error: `Timed out waiting for ${selector || expression || state}` });
      setTimeout(tick, 100);
    };
    tick();
  });
}

function performUpload(selector, files) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  if (el.tagName.toLowerCase() !== 'input' || el.type !== 'file') return { error: 'Element is not a file input' };
  return {
    status: 'needs_native_picker',
    selector,
    accept: el.accept || null,
    multiple: el.multiple || false,
    files
  };
}

function performEvaluate(code) {
  const source = String(code ?? '');
  try {
    const result = runEvaluationSource(source);
    return Promise.resolve(result)
      .then(r => serializeEvaluationPayload(r))
      .catch(e => serializeEvaluationError(e));
  } catch (e) {
    return serializeEvaluationError(e);
  }
}

function runEvaluationSource(source) {
  const hasExplicitReturn = /\breturn\b/.test(source);
  if (!hasExplicitReturn) {
    try {
      return eval(`(async () => (${source}))()`);
    } catch (expressionError) {
      // Fall back to function-body mode for multi-statement snippets.
    }
  }
  return eval(`(async () => { ${source} })()`);
}

function serializeEvaluationError(error) {
  return {
    error: error?.message || String(error),
    errorDetails: {
      name: error?.name || 'Error',
      message: error?.message || String(error),
      stack: typeof error?.stack === 'string' ? error.stack.split('\n').slice(0, 8).join('\n') : undefined
    }
  };
}

function serializeEvaluationPayload(value) {
  const state = { warnings: [], truncated: false, seen: typeof WeakSet !== 'undefined' ? new WeakSet() : null };
  const result = serializeEvaluationValue(value, state, 0);
  const payload = { result };
  if (value === undefined) {
    payload.result = null;
    payload.serialization = { undefinedResult: true, warnings: ['Evaluation returned undefined; use `return ...` or a single expression to return data.'] };
    return payload;
  }
  if (state.warnings.length || state.truncated) {
    payload.serialization = { truncated: state.truncated, warnings: state.warnings };
  }
  return payload;
}

function serializeEvaluationValue(value, state, depth) {
  if (value === null) return null;
  const type = typeof value;
  if (type === 'string' || type === 'number' || type === 'boolean') return value;
  if (type === 'undefined') return null;
  if (type === 'bigint') {
    state.warnings.push('Converted bigint to string.');
    return value.toString();
  }
  if (type === 'symbol' || type === 'function') {
    state.warnings.push(`Converted ${type} to string.`);
    return String(value);
  }
  if (depth >= 6) {
    state.truncated = true;
    return '[MaxDepth]';
  }
  if (state.seen && typeof value === 'object') {
    if (state.seen.has(value)) {
      state.warnings.push('Replaced circular reference.');
      return '[Circular]';
    }
    state.seen.add(value);
  }
  if (typeof Element !== 'undefined' && value instanceof Element) {
    const rect = value.getBoundingClientRect();
    return {
      nodeType: 'element',
      tagName: value.tagName.toLowerCase(),
      id: value.id || null,
      className: typeof value.className === 'string' ? value.className : null,
      textContent: (value.innerText || value.textContent || '').slice(0, 500),
      boundingBox: {
        x: Math.round(rect.x + window.scrollX),
        y: Math.round(rect.y + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      }
    };
  }
  if (typeof Node !== 'undefined' && value instanceof Node) {
    return { nodeType: value.nodeType, nodeName: value.nodeName, textContent: (value.textContent || '').slice(0, 500) };
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: typeof value.stack === 'string' ? value.stack.split('\n').slice(0, 8).join('\n') : undefined };
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    if (value.length > 100) state.truncated = true;
    return value.slice(0, 100).map(item => serializeEvaluationValue(item, state, depth + 1));
  }
  const output = {};
  const keys = Object.keys(value);
  if (keys.length > 100) state.truncated = true;
  for (const key of keys.slice(0, 100)) {
    try {
      output[key] = serializeEvaluationValue(value[key], state, depth + 1);
    } catch (err) {
      output[key] = `[Unserializable: ${err?.message || err}]`;
      state.warnings.push(`Could not serialize property ${key}.`);
    }
  }
  return output;
}

function scrollToElement(selector) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  return { scrolled: true, selector };
}

// ─── Initialization ──────────────────────────────────────────────────

console.log('[AgentBridge] Content script loaded:', window.location.href);
