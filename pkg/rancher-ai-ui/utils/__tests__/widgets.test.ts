import { parseRuntimeView } from '../widgets';

const podsTable = {
  kind:        'table',
  title:       'Pods',
  resource:    'pod',
  fromCluster: true
};

describe('parseRuntimeView', () => {
  it('reads the view JSON string of the tool call, also inside a Markdown code block', () => {
    const view = {
      name:    'Pods',
      cluster: 'local',
      widgets: [{
        type:    'widget',
        colSpan: 6,
        widget:  podsTable
      }]
    };

    for (const value of [JSON.stringify(view), `\`\`\`json\n${ JSON.stringify(view) }\n\`\`\``]) {
      expect(parseRuntimeView(value)).toStrictEqual({
        name:    'Pods',
        cluster: 'local',
        widgets: [{
          id:      'runtime-widget-0',
          colSpan: 6,
          widget:  {
            ...podsTable,
            cluster: 'local'
          }
        }],
      });
    }
  });

  it('reads a bare list of widget specs at full width', () => {
    const { widgets } = parseRuntimeView([podsTable]);

    expect(widgets).toHaveLength(1);
    expect(widgets[0].colSpan).toBe(12);
    expect(widgets[0].widget.kind).toBe('table');
  });

  it('drops entries without a widget kind, and anything that is not JSON', () => {
    expect(parseRuntimeView([null, 'table', { title: 'no kind' }, podsTable]).widgets).toHaveLength(1);
    expect(parseRuntimeView('not json').widgets).toStrictEqual([]);
  });

  it('clamps the column span and keeps at most 12 widgets', () => {
    expect(parseRuntimeView([{
      colSpan: 40,
      widget:  podsTable
    }, {
      colSpan: 0,
      widget:  podsTable
    }]).widgets.map((w) => w.colSpan)).toStrictEqual([12, 12]);
    expect(parseRuntimeView(Array(20).fill(podsTable)).widgets).toHaveLength(12);
  });

  it('gives widgets naming no cluster the view cluster, inside tabs too', () => {
    const { widgets } = parseRuntimeView({
      widgets: [
        {
          ...podsTable,
          cluster: 'c-other'
        },
        podsTable,
        {
          kind: 'tabs',
          tabs: [{ widgets: [{ widget: podsTable }] }]
        },
      ],
    }, 'c-asked');

    expect(widgets[0].widget.cluster).toBe('c-other');
    expect(widgets[1].widget.cluster).toBe('c-asked');
    expect((widgets[2].widget.tabs?.[0].widgets?.[0].widget as any).cluster).toBe('c-asked');
  });
});
