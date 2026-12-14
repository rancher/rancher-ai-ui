import {
  Context, ContextTag, SnapshotLink, SnapshotMetadata, SnapshotTable
} from '../types';

export const SNAPSHOT_LIMITS = {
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

function normalize(value?: string | null, max = SNAPSHOT_LIMITS.value): string {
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

function extractLinks(el: Element): SnapshotLink[] {
  const anchors = el.matches('a[href]') ? [el] : Array.from(el.querySelectorAll('a[href]'));
  const links: SnapshotLink[] = [];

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

    if (links.length >= SNAPSHOT_LIMITS.links) {
      break;
    }
  }

  return links;
}

function cellsText(row: Element, selector: string): string[] {
  return Array.from(row.querySelectorAll(selector))
    .slice(0, SNAPSHOT_LIMITS.tableCols)
    .map((c) => normalize(c.textContent));
}

function extractTables(el: Element): SnapshotTable[] {
  const tables = el.matches('table') ? [el] : Array.from(el.querySelectorAll('table'));

  return tables.slice(0, SNAPSHOT_LIMITS.tables).map((table) => {
    const headerRow = table.querySelector('thead tr') || table.querySelector('tr');
    const headers = headerRow ? cellsText(headerRow, 'th') : [];

    const rows = Array.from(table.querySelectorAll('tbody tr'))
      .map((row) => cellsText(row, 'td'))
      .filter((cells) => cells.some((c) => !!c))
      .slice(0, SNAPSHOT_LIMITS.tableRows);

    return {
      headers,
      rows
    };
  }).filter((t) => t.headers.length || t.rows.length);
}

function size(metadata: SnapshotMetadata): number {
  return JSON.stringify(metadata).length;
}

/**
 * Shrinks the metadata until its serialized size fits SNAPSHOT_LIMITS.total.
 */
export function boundSnapshotMetadata(metadata: SnapshotMetadata, max = SNAPSHOT_LIMITS.total): SnapshotMetadata {
  const out: SnapshotMetadata = JSON.parse(JSON.stringify(metadata));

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
export function extractSnapshotMetadata(el: Element, win: Window = window): SnapshotMetadata {
  const headings = Array.from(el.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    .map((h) => normalize(h.textContent))
    .filter((h) => !!h)
    .slice(0, SNAPSHOT_LIMITS.headings);

  const links = extractLinks(el);
  const tables = extractTables(el);
  const text = normalize(elementText(el), SNAPSHOT_LIMITS.text);

  const metadata: SnapshotMetadata = {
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

  return boundSnapshotMetadata(metadata);
}

/**
 * Builds the chat Context item for a snapshot.
 */
export function buildSnapshotContext(metadata: SnapshotMetadata, label: string, description: string): Context {
  return {
    tag:        ContextTag.SNAPSHOT,
    value:      metadata,
    valueLabel: label,
    description,
    icon:       'icon-search',
  };
}
