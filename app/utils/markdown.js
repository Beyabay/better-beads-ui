import DOMPurify from 'dompurify';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { marked } from 'marked';

// Anybody who can write an issue writes this HTML. It must not restyle the page,
// stand in for a part of it, or ask for a password.
const SANITIZE_OPTIONS = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ['style', 'form', 'button', 'select', 'textarea', 'dialog'],
  FORBID_ATTR: ['style', 'class', 'id', 'name'],
  ALLOW_DATA_ATTR: false
};

/**
 * Render Markdown safely as HTML using marked and DOMPurify.
 * Returns a lit-html TemplateResult via the unsafeHTML directive so it can be
 * embedded directly in templates.
 *
 * @param {string} markdown - Markdown source text
 */
export function renderMarkdown(markdown) {
  const parsed = /** @type {string} */ (marked.parse(markdown));
  const content = DOMPurify.sanitize(parsed, {
    ...SANITIZE_OPTIONS,
    RETURN_DOM_FRAGMENT: true
  });
  if (!content) {
    return unsafeHTML('');
  }
  for (const box of Array.from(content.querySelectorAll('input'))) {
    if (box.type !== 'checkbox') {
      box.remove();
      continue;
    }
    box.disabled = true;
    box.setAttribute(
      'aria-label',
      box.hasAttribute('checked') ? 'Done' : 'To do'
    );
  }
  // Code can be wider than the screen, and must scroll without a mouse too.
  for (const code of Array.from(content.querySelectorAll('pre'))) {
    code.tabIndex = 0;
  }
  const container = document.createElement('div');
  container.append(content);
  return unsafeHTML(container.innerHTML);
}
