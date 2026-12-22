/**
 * Runtime views: dashboards of widgets built for one chat answer (see the show-widgets UI tool) and never saved.
 *
 * The widgets themselves are drawn by the Configurable Views extension, which registers each kind as the
 * dynamic component `configurable-views-widget-<kind>`; the view around them - parsing what the LLM
 * returned and laying it out - is the AI assistant's own.
 */

/** What the name of every widget component Configurable Views registers starts with; the rest is its kind. */
export const WIDGET_COMPONENT_PREFIX = 'configurable-views-widget-';

export const GRID_COLUMNS = 12;

/** The most widgets a runtime view shows, so a runaway answer cannot flood the page with requests. */
export const MAX_RUNTIME_WIDGETS = 12;

export interface RuntimeWidget {
  kind: string;
  cluster?: string;
  tabs?: { widgets?: RuntimeWidgetNode[] }[];
  [key: string]: unknown;
}

export interface RuntimeWidgetNode {
  id: string;
  colSpan: number;
  widget: RuntimeWidget;
}

export interface ResolvedRuntimeWidgetNode extends RuntimeWidgetNode {
  component: unknown;
}

export interface RuntimeView {
  name: string;
  cluster: string;
  widgets: RuntimeWidgetNode[];
}

export function listRegisteredWidgets(extensionManager: any): string[] {
  return (extensionManager?.listDynamic?.('component') || [])
    .filter((name: string) => name.startsWith(WIDGET_COMPONENT_PREFIX));
}

export function resolveRuntimeWidgets(
  widgets: RuntimeWidgetNode[],
  extensionManager: any,
  registeredWidgets: string[] = listRegisteredWidgets(extensionManager)
): ResolvedRuntimeWidgetNode[] {
  return widgets.map((node) => {
    const name = `${ WIDGET_COMPONENT_PREFIX }${ node.widget.kind }`;

    return {
      ...node,
      component: registeredWidgets.includes(name) ? extensionManager.getDynamic('component', name) : null,
    };
  });
}

type Loose = Record<string, any>;

function isObject(value: unknown): value is Loose {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function clampSpan(span: unknown): number {
  const value = Math.round(Number(span));

  return Number.isFinite(value) && value >= 1 ? Math.min(value, GRID_COLUMNS) : GRID_COLUMNS;
}

/**
 * Parses a JSON string, also when the LLM wrapped it in a Markdown code block.
 */
function parseJson(value: string): unknown {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/);

  try {
    return JSON.parse((fenced ? fenced[1] : value).trim());
  } catch {
    return null;
  }
}

/**
 * A widget naming no cluster shows `cluster`; so do the widgets in its tabs.
 */
function withCluster(widget: RuntimeWidget, cluster: string): RuntimeWidget {
  const out: RuntimeWidget = { ...widget };

  if (!out.cluster && cluster) {
    out.cluster = cluster;
  }

  if (Array.isArray(out.tabs)) {
    out.tabs = out.tabs.map((tab) => ({
      ...tab,
      widgets: Array.isArray(tab?.widgets) ? tab.widgets.map((node) => (isObject(node) && isObject(node.widget) ? {
        ...node,
        widget: withCluster(node.widget as RuntimeWidget, cluster)
      } : node)) : tab?.widgets,
    }));
  }

  return out;
}

/**
 * Reads a runtime view from what an LLM handed over: a view (`{ name, cluster, widgets }`), its JSON string
 * (optionally in a Markdown code block), or the widget list itself. Each entry is a grid node
 * (`{ type: 'widget', colSpan, widget }`) or a bare widget spec (`{ kind, ... }`), which spans the whole width.
 * Entries without a widget kind are dropped.
 *
 * @param value What the LLM returned.
 * @param cluster The cluster the widgets naming none show; the view's own `cluster` wins when it names one.
 */
export function parseRuntimeView(value: unknown, cluster = ''): RuntimeView {
  const parsed = typeof value === 'string' ? parseJson(value) : value;
  const view = isObject(parsed) ? parsed : {};
  const list = Array.isArray(parsed) ? parsed : (Array.isArray(view.widgets) ? view.widgets : []);
  const viewCluster = (typeof view.cluster === 'string' && view.cluster) || cluster;

  const widgets = list
    .map((entry: unknown, i: number): RuntimeWidgetNode | null => {
      if (!isObject(entry)) {
        return null;
      }

      const widget = isObject(entry.widget) ? entry.widget : entry;

      if (typeof widget.kind !== 'string' || !widget.kind) {
        return null;
      }

      return {
        id:      typeof entry.id === 'string' && entry.id ? entry.id : `runtime-widget-${ i }`,
        colSpan: clampSpan(entry.colSpan),
        widget:  withCluster(widget as RuntimeWidget, viewCluster),
      };
    })
    .filter((node): node is RuntimeWidgetNode => !!node)
    .slice(0, MAX_RUNTIME_WIDGETS);

  return {
    name:    typeof view.name === 'string' ? view.name : '',
    cluster: viewCluster,
    widgets,
  };
}
