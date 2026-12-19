import { randomUUID } from 'node:crypto';

/**
 * Minimal in-memory stand-in for the Prisma delegates the connector services
 * use. It supports equality, null, `in`, `not`, comparison operators, `OR`,
 * `AND`, relation `include`/`select` (resolved as a superset of fields) and
 * `$transaction` (callback form, no isolation). Enough for flow tests; real
 * SQL semantics are covered by the opt-in integration tests.
 */
type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const RELATIONS: Record<string, Record<string, { table: string; fk: string; many?: boolean }>> = {
  connectorGrant: {
    client: { table: 'connectorClient', fk: 'clientRowId' },
    user: { table: 'user', fk: 'userId' },
  },
  connectorAuthRequest: { client: { table: 'connectorClient', fk: 'clientRowId' } },
  connectorAuthCode: { grant: { table: 'connectorGrant', fk: 'grantId' } },
  connectorRefreshToken: { grant: { table: 'connectorGrant', fk: 'grantId' } },
};

/** Column defaults from prisma/schema.prisma that the services rely on. */
const DEFAULTS: Record<string, Row> = {
  mcpOperationProposal: {
    status: 'PENDING',
    resourceVersion: null,
    priceSnapshot: null,
    decidedAt: null,
    executedAt: null,
    resultRef: null,
    errorCode: null,
  },
  entryDraft: { version: 1, grantId: null },
  connectorGrant: { revokedAt: null, lastUsedAt: null },
  connectorClient: { disabledAt: null, lastUsedAt: null },
};

const isOperatorObject = (value: unknown): value is Record<string, unknown> =>
  !!value &&
  typeof value === 'object' &&
  !(value instanceof Date) &&
  Object.keys(value).some((key) =>
    ['in', 'not', 'gt', 'gte', 'lt', 'lte', 'equals', 'contains', 'startsWith'].includes(key),
  );

const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : value);

function matchValue(actual: unknown, expected: unknown): boolean {
  const a = actual === undefined ? null : actual;
  if (expected === null) return a === null;
  if (isOperatorObject(expected)) {
    for (const [op, operand] of Object.entries(expected)) {
      const x = comparable(a);
      const y = comparable(operand);
      if (op === 'in' && !(operand as unknown[]).map(comparable).includes(x)) return false;
      if (op === 'not' && (operand === null ? a === null : matchValue(a, operand))) return false;
      if (op === 'equals' && x !== y) return false;
      if (op === 'gt' && !(a !== null && (x as number) > (y as number))) return false;
      if (op === 'gte' && !(a !== null && (x as number) >= (y as number))) return false;
      if (op === 'lt' && !(a !== null && (x as number) < (y as number))) return false;
      if (op === 'lte' && !(a !== null && (x as number) <= (y as number))) return false;
      if (op === 'contains' && !(typeof a === 'string' && a.includes(String(operand))))
        return false;
      if (op === 'startsWith' && !(typeof a === 'string' && a.startsWith(String(operand))))
        return false;
    }
    return true;
  }
  return comparable(a) === comparable(expected);
}

export function createFakeDb(seed: Record<string, Row[]> = {}) {
  const tables = new Map<string, Row[]>();
  const table = (name: string) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name)!;
  };
  for (const [name, rows] of Object.entries(seed))
    table(name).push(...rows.map((row) => ({ ...row })));

  const matches = (name: string, row: Row, where: Where | undefined): boolean => {
    if (!where) return true;
    return Object.entries(where).every(([key, expected]) => {
      if (key === 'OR') return (expected as Where[]).some((part) => matches(name, row, part));
      if (key === 'AND') return (expected as Where[]).every((part) => matches(name, row, part));
      if (key === 'NOT') return !matches(name, row, expected as Where);
      const relation = RELATIONS[name]?.[key];
      if (relation && expected && typeof expected === 'object') {
        const target = table(relation.table).find((other) => other.id === row[relation.fk]);
        return !!target && matches(relation.table, target, expected as Where);
      }
      // Compound unique keys, e.g. userId_idempotencyKey: { userId, idempotencyKey }
      if (
        key.includes('_') &&
        expected &&
        typeof expected === 'object' &&
        !isOperatorObject(expected) &&
        !(expected instanceof Date)
      ) {
        return matches(name, row, expected as Where);
      }
      return matchValue(row[key], expected);
    });
  };

  const resolve = (name: string, row: Row, include: Record<string, unknown> | undefined): Row => {
    const result: Row = { ...row };
    if (!include) return result;
    for (const [key, spec] of Object.entries(include)) {
      const relation = RELATIONS[name]?.[key];
      // Prisma returns null, never undefined, for selected scalar columns.
      if (!relation && spec === true && result[key] === undefined) result[key] = null;
      if (!relation || !spec) continue;
      const target = table(relation.table).find((other) => other.id === row[relation.fk]);
      const nested =
        spec && typeof spec === 'object'
          ? ((spec as { include?: Record<string, unknown>; select?: Record<string, unknown> })
              .include ?? (spec as { select?: Record<string, unknown> }).select)
          : undefined;
      result[key] = target ? resolve(relation.table, target, nested) : null;
    }
    return result;
  };

  const applyData = (row: Row, data: Row) => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && 'increment' in (value as Row)) {
        row[key] = Number(row[key] ?? 0) + Number((value as { increment: number }).increment);
      } else {
        row[key] = value;
      }
    }
    row.updatedAt = new Date();
  };

  const delegate = (name: string) => ({
    findUnique: async (args: { where: Where; include?: Row; select?: Row }) => {
      const row = table(name).find((candidate) => matches(name, candidate, args.where));
      return row ? resolve(name, row, (args.include ?? args.select) as Row) : null;
    },
    findUniqueOrThrow: async (args: { where: Where }) => {
      const row = table(name).find((candidate) => matches(name, candidate, args.where));
      if (!row) throw new Error(`${name} not found`);
      return { ...row };
    },
    findFirst: async (args: { where?: Where; include?: Row; select?: Row } = {}) => {
      const row = table(name).find((candidate) => matches(name, candidate, args.where));
      return row ? resolve(name, row, (args.include ?? args.select) as Row) : null;
    },
    findMany: async (args: { where?: Where; include?: Row; select?: Row; take?: number } = {}) =>
      table(name)
        .filter((candidate) => matches(name, candidate, args.where))
        .slice(0, args.take ?? Number.MAX_SAFE_INTEGER)
        .map((row) => resolve(name, row, (args.include ?? args.select) as Row)),
    count: async (args: { where?: Where } = {}) =>
      table(name).filter((candidate) => matches(name, candidate, args.where)).length,
    create: async (args: { data: Row }) => {
      const row: Row = {
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...DEFAULTS[name],
        ...args.data,
      };
      table(name).push(row);
      return { ...row };
    },
    createMany: async (args: { data: Row[] }) => {
      for (const data of args.data)
        table(name).push({ id: randomUUID(), createdAt: new Date(), ...data });
      return { count: args.data.length };
    },
    update: async (args: { where: Where; data: Row }) => {
      const row = table(name).find((candidate) => matches(name, candidate, args.where));
      if (!row) throw new Error(`${name} not found`);
      applyData(row, args.data);
      return { ...row };
    },
    updateMany: async (args: { where?: Where; data: Row }) => {
      const rows = table(name).filter((candidate) => matches(name, candidate, args.where));
      for (const row of rows) applyData(row, args.data);
      return { count: rows.length };
    },
    upsert: async (args: { where: Where; create: Row; update: Row }) => {
      const row = table(name).find((candidate) => matches(name, candidate, args.where));
      if (row) {
        applyData(row, args.update);
        return { ...row };
      }
      const created: Row = {
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...args.create,
      };
      table(name).push(created);
      return { ...created };
    },
    aggregate: async (args: { where?: Where; _sum?: Record<string, boolean> }) => {
      const rows = table(name).filter((candidate) => matches(name, candidate, args.where));
      const sum: Record<string, number | null> = {};
      for (const field of Object.keys(args._sum ?? {})) {
        sum[field] = rows.length
          ? rows.reduce((total, row) => total + Number(row[field] ?? 0), 0)
          : null;
      }
      return { _sum: sum };
    },
    deleteMany: async (args: { where?: Where } = {}) => {
      const rows = table(name);
      const keep = rows.filter((candidate) => !matches(name, candidate, args.where));
      const count = rows.length - keep.length;
      tables.set(name, keep);
      return { count };
    },
  });

  const db: Record<string, unknown> = {
    rows: (name: string) => table(name),
  };
  const proxy = new Proxy(db, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === '$transaction') {
        return async (fn: unknown) =>
          typeof fn === 'function'
            ? (fn as (tx: unknown) => unknown)(proxy)
            : Promise.all(fn as unknown[]);
      }
      if (prop === 'then') return undefined;
      target[prop] = delegate(prop);
      return target[prop];
    },
  });
  return proxy as unknown as Record<string, never> & { rows: (name: string) => Row[] };
}
