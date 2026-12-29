import DOMPurify from 'dompurify';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { marked } from 'marked';

/**
 * Render Markdown safely as HTML using marked and DOMPurify.
 * Returns a lit-html TemplateResult via the unsafeHTML directive so it can be
 * embedded directly in templates.
 *
 * @param {string} markdown - Markdown source text
 */
export function renderMarkdown(markdown) {
  const parsed = /** @type {string} */ (marked.parse(markdown));
  const content = DOMPurify.sanitize(parsed, { RETURN_DOM_FRAGMENT: true });
  for (const box of Array.from(
    content.querySelectorAll('input[type="checkbox"]')
  )) {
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
