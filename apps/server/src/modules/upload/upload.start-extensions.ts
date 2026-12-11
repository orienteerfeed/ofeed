const OFEED_NAMESPACE = 'https://ofeed.live/xml/extensions/1';
// Keep accepting the earlier announced OFEED URI while exporters migrate.
const PREVIOUS_OFEED_NAMESPACE = 'https://orienteerfeed.com/xml/extensions/1';
const IOF_NAMESPACE = 'http://www.orienteering.org/datastandard/3.0';
// TODO(#582): Remove the QuickEvent namespace and qe: fallback after all
// affected clients have migrated to the OFEED extension namespace.
const QUICK_EVENT_NAMESPACE = 'http://quickevent.cz/datastandard/extensions';

type XmlRecord = Record<string, unknown>;
type NamespaceBindings = ReadonlyMap<string, string>;
type ExtensionField = { value: unknown; rank: number; bindings: NamespaceBindings };
type StartFields = {
  StartMode?: unknown;
  StartWindow?: { StartTime?: unknown; EndTime?: unknown };
};

// Keep xml2js's existing string attributes/value shapes intact for other IOF
// consumers. Only the class extensions need resolved namespace bindings.
const classExtensionBindings = new WeakMap<XmlRecord, NamespaceBindings>();
const emptyBindings: NamespaceBindings = new Map();

function asRecord(value: unknown): XmlRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as XmlRecord)
    : undefined;
}

function elements(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined ? [] : [value];
}

function withDeclarations(inherited: NamespaceBindings, value: unknown): NamespaceBindings {
  const attrs = asRecord(asRecord(value)?.ATTR);
  if (!attrs) return inherited;
  let updated: Map<string, string> | undefined;
  for (const [name, uri] of Object.entries(attrs)) {
    if (typeof uri !== 'string' || (name !== 'xmlns' && !name.startsWith('xmlns:'))) continue;
    updated ??= new Map(inherited);
    updated.set(name === 'xmlns' ? '' : name.slice(6), uri);
  }
  return updated ?? inherited;
}

function rememberClass(value: unknown, inherited: NamespaceBindings) {
  const record = asRecord(value);
  if (!record) return;
  const bindings = withDeclarations(inherited, record);
  for (const child of elements(record.Extensions)) {
    const extensions = asRecord(child);
    if (extensions) classExtensionBindings.set(extensions, withDeclarations(bindings, extensions));
  }
}

export function rememberClassExtensionNamespaces(document: XmlRecord): void {
  for (const child of elements(document.Class)) rememberClass(child, emptyBindings);
  for (const [rootName, groupName] of [
    ['StartList', 'ClassStart'],
    ['ResultList', 'ClassResult'],
  ] as const) {
    for (const root of elements(document[rootName])) {
      const rootBindings = withDeclarations(emptyBindings, root);
      for (const group of elements(asRecord(root)?.[groupName])) {
        const groupBindings = withDeclarations(rootBindings, group);
        for (const child of elements(asRecord(group)?.Class)) rememberClass(child, groupBindings);
      }
    }
  }
}

function priority(prefix: string, uri: string | undefined): number {
  if (uri === OFEED_NAMESPACE) return 4;
  if (uri === PREVIOUS_OFEED_NAMESPACE) return 3;
  if (uri === QUICK_EVENT_NAMESPACE || prefix === 'qe') return 2;
  if (!prefix && (!uri || uri === IOF_NAMESPACE)) return 1;
  return 0;
}

function selectField(
  node: XmlRecord,
  localName: string,
  inherited: NamespaceBindings,
): ExtensionField | undefined {
  let selected: ExtensionField | undefined;
  for (const [name, children] of Object.entries(node)) {
    const colon = name.indexOf(':');
    if (name.slice(colon + 1) !== localName) continue;
    const prefix = colon === -1 ? '' : name.slice(0, colon);
    for (const value of elements(children)) {
      // A declaration on the element itself applies to its own qualified name.
      const bindings = withDeclarations(inherited, value);
      const rank = priority(prefix, bindings.get(prefix));
      if (rank > (selected?.rank ?? 0)) selected = { value, rank, bindings };
    }
  }
  return selected;
}

export function readClassStartFields(value: unknown): StartFields {
  const extensions = asRecord(elements(value)[0]);
  if (!extensions) return {};
  const bindings =
    classExtensionBindings.get(extensions) ?? withDeclarations(emptyBindings, extensions);
  const mode = selectField(extensions, 'StartMode', bindings);
  const window = selectField(extensions, 'StartWindow', bindings);
  const windowRecord = asRecord(window?.value);
  const fields: StartFields = {};
  if (mode) fields.StartMode = mode.value;
  if (window && windowRecord) {
    const from = selectField(windowRecord, 'StartTime', window.bindings);
    const to = selectField(windowRecord, 'EndTime', window.bindings);
    fields.StartWindow = {};
    if (from) fields.StartWindow.StartTime = from.value;
    if (to) fields.StartWindow.EndTime = to.value;
  }
  return fields;
}
