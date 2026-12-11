import {
  Context, ContextTag, ScreenshotLink, ScreenshotMetadata, ScreenshotTable
} from '../types';

export const SCREENSHOT_LIMITS = {
  text:      2000,
  value:     200,
  headings:  10,
  links:     20,
  tables:    3,
  tableRows: 20,
  tableCols: 10,
  // Max length of the serialized metadata sent to the AI agent
  total:     8000,
};

const IGNORED_TAGS = ['script', 'style', 'noscript', 'template', 'svg'];

function normalize(value?: string | null, max = SCREENSHOT_LIMITS.value): string {
  const out = (value || '').replace(/\s+/g, ' ').trim();

  return out.length > max ? `${ out.substring(0, max) }...` : out;
}

/**
 * Visible text of an element. Uses innerText when the browser supports it (it skips hidden content),
 * otherwise falls back to textContent without script/style content.
 */
function elementText(el: Element): string {
  const inner = (el as HTMLElement).innerText;

  if (typeof inner === 'string' && inner.trim()) {
    return inner;
  }

  const clone = el.cloneNode(true) as Element;

  clone.querySelectorAll(IGNORED_TAGS.join(',')).forEach((n) => n.remove());

  return clone.textContent || '';
}

function areaHeading(el: Element): string | undefined {
  const heading = el.matches('h1,h2,h3,h4,h5,h6') ? el : el.querySelector('h1,h2,h3,h4,h5,h6');

  return heading ? normalize(heading.textContent) || undefined : undefined;
}

function extractLinks(el: Element): ScreenshotLink[] {
  const anchors = el.matches('a[href]') ? [el] : Array.from(el.querySelectorAll('a[href]'));
  const links: ScreenshotLink[] = [];

  for (const a of anchors) {
    const text = normalize(a.textContent);
    const href = a.getAttribute('href') || '';

    if (!text || !href || href.startsWith('javascript:') || links.find((l) => l.href === href && l.text === text)) {
      continue;
    }

    links.push({
      text,
      href
    });

    if (links.length >= SCREENSHOT_LIMITS.links) {
      break;
    }
  }

  return links;
}

function cellsText(row: Element, selector: string): string[] {
  return Array.from(row.querySelectorAll(selector))
    .slice(0, SCREENSHOT_LIMITS.tableCols)
    .map((c) => normalize(c.textContent));
}

function extractTables(el: Element): ScreenshotTable[] {
  const tables = el.matches('table') ? [el] : Array.from(el.querySelectorAll('table'));

  return tables.slice(0, SCREENSHOT_LIMITS.tables).map((table) => {
    const headerRow = table.querySelector('thead tr') || table.querySelector('tr');
    const headers = headerRow ? cellsText(headerRow, 'th') : [];

    const rows = Array.from(table.querySelectorAll('tbody tr'))
      .map((row) => cellsText(row, 'td'))
      .filter((cells) => cells.some((c) => !!c))
      .slice(0, SCREENSHOT_LIMITS.tableRows);

    return {
      headers,
      rows
    };
  }).filter((t) => t.headers.length || t.rows.length);
}

function size(metadata: ScreenshotMetadata): number {
  return JSON.stringify(metadata).length;
}

/**
 * Shrinks the metadata until its serialized size fits SCREENSHOT_LIMITS.total.
 */
export function boundScreenshotMetadata(metadata: ScreenshotMetadata, max = SCREENSHOT_LIMITS.total): ScreenshotMetadata {
  const out: ScreenshotMetadata = JSON.parse(JSON.stringify(metadata));

  if (size(out) <= max) {
    return out;
  }

  out.truncated = true;

  // Drop table rows, then links, then headings, one at a time
  for (const table of [...(out.tables || [])].reverse()) {
    while (table.rows.length && size(out) > max) {
      table.rows.pop();
    }
  }

  while (out.links?.length && size(out) > max) {
    out.links.pop();
  }

  while (out.headings?.length && size(out) > max) {
    out.headings.pop();
  }

  if (out.text && size(out) > max) {
    const excess = size(out) - max;

    out.text = out.text.substring(0, Math.max(0, out.text.length - excess - 3));
  }

  if (size(out) > max) {
    delete out.tables;
    delete out.links;
    delete out.headings;
    delete out.text;
  }

  return out;
}

/**
 * Converts a selected DOM area into structured metadata (text, structure, links and tables)
 * that can be sent to the AI agent as context.
 *
 * Form field values are never collected to avoid leaking secrets.
 */
export function extractScreenshotMetadata(el: Element, win: Window = window): ScreenshotMetadata {
  const headings = Array.from(el.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    .map((h) => normalize(h.textContent))
    .filter((h) => !!h)
    .slice(0, SCREENSHOT_LIMITS.headings);

  const links = extractLinks(el);
  const tables = extractTables(el);
  const text = normalize(elementText(el), SCREENSHOT_LIMITS.text);

  const metadata: ScreenshotMetadata = {
    page: {
      path:  `${ win.location?.pathname || '' }${ win.location?.search || '' }`,
      title: normalize(win.document?.title),
    },
    area: {
      element: el.tagName.toLowerCase(),
      role:    el.getAttribute('role') || undefined,
      label:   normalize(el.getAttribute('aria-label')) || undefined,
      testId:  el.getAttribute('data-testid') || undefined,
      heading: areaHeading(el),
    },
    ...(headings.length ? { headings } : {}),
    ...(text ? { text } : {}),
    ...(links.length ? { links } : {}),
    ...(tables.length ? { tables } : {}),
  };

  return boundScreenshotMetadata(metadata);
}

/**
 * Builds the chat Context item for a screenshot.
 */
export function buildScreenshotContext(metadata: ScreenshotMetadata, label: string, description: string): Context {
  return {
    tag:        ContextTag.SCREENSHOT,
    value:      metadata,
    valueLabel: label,
    description,
    icon:       'icon-search',
  };
}
