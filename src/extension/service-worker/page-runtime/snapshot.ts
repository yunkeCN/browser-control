// ─── Content script functions (serialized for executeScript) ─────────

export function getAccessibilitySnapshot(options: any = {}) {
  const maxDepthOption = Number.isFinite(options?.maxDepth) ? Math.max(0, Math.min(Number(options.maxDepth), 50)) : 20;
  const roleFilter = Array.isArray(options?.roles) ? new Set(options.roles.map((r: unknown) => String(r).toLowerCase())) : null;
  const tagFilter = Array.isArray(options?.tags) ? new Set(options.tags.map((t: unknown) => String(t).toLowerCase())) : null;
  const hasVisibleText = options?.hasVisibleText === true;
  const textIncludes = options?.textIncludes ? String(options.textIncludes) : '';
  const viewportOnly = options?.viewportOnly === true;
  const maxElements = Number.isFinite(options?.maxElements) ? Math.max(0, Number(options.maxElements)) : Infinity;
  let totalBeforeFilter = 0;
  let truncated = false;

  // Build a simplified accessibility tree
  function buildA11yTree(node: Node, depth = 0, maxDepth = maxDepthOption): any[] | null {
    if (depth > maxDepth) return null;

    const elements: any[] = [];
    const walker = document.createTreeWalker(
      node,
      NodeFilter.SHOW_ELEMENT,
      {
        acceptNode: (el: Node) => {
          const element = el as Element;
          // Only include visible, interactable elements
          const rect = element.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return NodeFilter.FILTER_SKIP;
          const style = window.getComputedStyle(element);
          if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_SKIP;

          const tag = element.tagName.toLowerCase();
          const interactiveTags = ['a', 'button', 'input', 'select', 'textarea', 'form',
            'img', 'video', 'audio', 'iframe', 'details', 'summary', 'option', 'label'];
          const hasClickHandler = (element as HTMLElement).onclick || element.getAttribute('onclick');
          const isContent = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'div', 'li',
            'td', 'th', 'pre', 'code', 'blockquote'].includes(tag);

          if (interactiveTags.includes(tag) || hasClickHandler || isContent) {
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_SKIP;
        }
      }
    );

    let lastId = 0;
    const result: any[] = [];

    while (walker.nextNode()) {
      const el = walker.currentNode as any;
      const id = `@e${++lastId}`;

      // Tag element so @e references can be resolved later by findElement
      el.setAttribute('data-agent-id', id);

      const tag = el.tagName.toLowerCase();
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const aria = {
        role: el.getAttribute('role') || el.getAttribute('aria-role') || inferRole(el),
        name: el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
              el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || '',
        description: el.getAttribute('aria-description') || ''
      };

      // Generate CSS selector
      let cssSelector = tag;
      if (el.id) cssSelector = `#${CSS.escape(el.id)}`;
      else if (el.className && typeof el.className === 'string') {
        const cls = el.className.trim().split(/\s+/).slice(0, 2).map((c: string) => CSS.escape(c)).join('.');
        if (cls) cssSelector = `${tag}.${cls}`;
      }

      totalBeforeFilter += 1;
      const elementRecord = {
        id,
        tag,
        role: aria.role,
        name: aria.name || getVisibleText(el)?.substring(0, 100) || '',
        description: aria.description,
        cssSelector,
        testId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || null,
        href: el.getAttribute('href') || null,
        visibleText: getVisibleText(el)?.substring(0, 200) || null,
        boundingBox: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        enabled: !el.disabled,
        visible: style.display !== 'none' && style.visibility !== 'hidden',
        attributes: {
          type: el.getAttribute('type') || null,
          value: el.tagName === 'INPUT' ? el.value?.substring(0, 100) : null,
          checked: el.checked || null,
          placeholder: el.getAttribute('placeholder') || null
        }
      };
      const text = elementRecord.visibleText || elementRecord.name || '';
      const inViewport = rect.bottom >= 0 && rect.right >= 0 && rect.top <= window.innerHeight && rect.left <= window.innerWidth;
      const include =
        (!roleFilter || roleFilter.has(String(elementRecord.role || '').toLowerCase())) &&
        (!tagFilter || tagFilter.has(tag)) &&
        (!hasVisibleText || Boolean(text)) &&
        (!textIncludes || String(text).includes(textIncludes)) &&
        (!viewportOnly || inViewport);
      if (include) {
        if (result.length < maxElements) result.push(elementRecord);
        else truncated = true;
      }
    }

    return result;
  }

  function inferRole(el: any): string {
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute('type');
    const roleMap: Record<string, string> = {
      a: 'link', button: 'button', input: type === 'checkbox' ? 'checkbox' :
        type === 'radio' ? 'radio' : type === 'submit' ? 'button' : 'textbox',
      select: 'combobox', textarea: 'textbox', img: 'img',
      h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
      nav: 'navigation', main: 'main', form: 'form',
      table: 'table', li: 'listitem', ul: 'list', ol: 'list',
      video: 'video', audio: 'audio'
    };
    return roleMap[tag] || 'generic';
  }

  function getVisibleText(el: any): string {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return el.value || el.placeholder || '';
    if (el.tagName === 'IMG') return el.alt || '';
    const text = el.textContent?.trim();
    if (text && text.length < 500) return text;
    return el.innerText?.trim()?.substring(0, 200) || '';
  }

  const elements = buildA11yTree(document.body) || [];
  return {
    elements,
    url: window.location.href,
    title: document.title,
    totalBeforeFilter,
    returned: elements.length,
    truncated,
    filters: {
      maxDepth: maxDepthOption,
      roles: options?.roles || null,
      tags: options?.tags || null,
      hasVisibleText,
      textIncludes: textIncludes || null,
      viewportOnly,
      maxElements: Number.isFinite(maxElements) ? maxElements : null
    }
  };
}
