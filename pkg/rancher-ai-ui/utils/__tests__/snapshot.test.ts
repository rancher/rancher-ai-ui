import { describe, it, expect } from '@jest/globals';
import { boundSnapshotMetadata, buildSnapshotContext, extractSnapshotMetadata, SNAPSHOT_LIMITS } from '../snapshot';
import { formatWSInputMessage } from '../format';
import { ContextTag, SnapshotMetadata } from '../../types';

function render(html: string): Element {
  document.body.innerHTML = `<div id="area">${ html }</div>`;

  return document.getElementById('area') as Element;
}

describe('extractSnapshotMetadata', () => {
  it('should extract page, area, headings, text, links and tables from the selected element', () => {
    document.title = 'Deployments';
    const el = render(`
      <section role="region" aria-label="Workloads" data-testid="workloads">
        <h2>Deployments</h2>
        <style>.x { color: red; }</style>
        <a href="/c/local/explorer/apps.deployment/default/web">web</a>
        <table>
          <thead><tr><th>State</th><th>Name</th></tr></thead>
          <tbody>
            <tr><td>Active</td><td>web</td></tr>
            <tr><td>Error</td><td>db</td></tr>
          </tbody>
        </table>
        <input type="password" value="secret" />
      </section>
    `).querySelector('section') as Element;

    const metadata = extractSnapshotMetadata(el);

    expect(metadata.page).toStrictEqual({
      path:  window.location.pathname,
      title: 'Deployments'
    });
    expect(metadata.area).toStrictEqual({
      element: 'section',
      role:    'region',
      label:   'Workloads',
      testId:  'workloads',
      heading: 'Deployments',
    });
    expect(metadata.headings).toStrictEqual(['Deployments']);
    expect(metadata.links).toStrictEqual([{
      text: 'web',
      href: '/c/local/explorer/apps.deployment/default/web'
    }]);
    expect(metadata.tables).toStrictEqual([{
      headers: ['State', 'Name'],
      rows:    [['Active', 'web'], ['Error', 'db']],
    }]);
    expect(metadata.text).toContain('Deployments');
    expect(metadata.text).not.toContain('color: red');
    expect(JSON.stringify(metadata)).not.toContain('secret');
    expect(metadata.truncated).toBeUndefined();
  });

  it('should omit empty sections', () => {
    const metadata = extractSnapshotMetadata(render('<span></span>').firstElementChild as Element);

    expect(metadata.area.element).toBe('span');
    expect(metadata).not.toHaveProperty('text');
    expect(metadata).not.toHaveProperty('links');
    expect(metadata).not.toHaveProperty('tables');
    expect(metadata).not.toHaveProperty('headings');
  });

  it('should bound the size of very large selections', () => {
    const rows = Array.from({ length: 200 }, (_, i) => `<tr><td>${ 'x'.repeat(90) }${ i }</td><td><a href="/r/${ i }">resource-${ i }</a></td></tr>`).join('');
    const el = render(`<table><thead><tr><th>A</th></tr></thead><tbody>${ rows }</tbody></table>`);

    const metadata = extractSnapshotMetadata(el);

    expect(JSON.stringify(metadata).length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.total);
    expect(metadata.tables?.[0].rows.length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.tableRows);
    expect(metadata.links?.length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.links);
    expect(metadata.text?.length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.text + 3);
  });
});

describe('boundSnapshotMetadata', () => {
  const metadata: SnapshotMetadata = {
    page:   {
      path:  '/c/local',
      title: 'Rancher'
    },
    area:   { element: 'div' },
    text:   'a'.repeat(500),
    links:  Array.from({ length: 10 }, (_, i) => ({
      text: `link-${ i }`,
      href: `/l/${ i }`
    })),
    tables: [{
      headers: ['h'],
      rows:    Array.from({ length: 10 }, (_, i) => [`row-${ i }`])
    }],
  };

  it('should not change metadata within the limit', () => {
    expect(boundSnapshotMetadata(metadata)).toStrictEqual(metadata);
  });

  it('should trim tables, links and text to fit the limit and flag truncation', () => {
    const out = boundSnapshotMetadata(metadata, 400);

    expect(JSON.stringify(out).length).toBeLessThanOrEqual(400);
    expect(out.truncated).toBe(true);
    expect(out.page).toStrictEqual(metadata.page);
    expect(out.area).toStrictEqual(metadata.area);
  });
});

describe('snapshot context in WS message', () => {
  it('should include the snapshot metadata under its own tag in the WS payload context', () => {
    const metadata = extractSnapshotMetadata(render('<h1>Pods</h1><p>nginx Running</p>'));
    const context = buildSnapshotContext(metadata, 'Snapshot', 'Selected area');

    expect(context).toMatchObject({
      tag:         ContextTag.SNAPSHOT,
      valueLabel:  'Snapshot',
      description: 'Selected area'
    });

    const payload = JSON.parse(formatWSInputMessage({
      prompt:  'What is wrong here?',
      context: [{
        tag:   'cluster',
        value: 'local'
      }, context],
    }));

    expect(payload.context).toStrictEqual({
      cluster:    'local',
      snapshot: metadata
    });
    expect(payload.context.snapshot.headings).toStrictEqual(['Pods']);
  });
});
