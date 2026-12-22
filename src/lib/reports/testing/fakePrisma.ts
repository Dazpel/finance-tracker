// Test helper. An in-memory stand-in for the few Prisma calls the report code
// makes, so tests can assert on the resulting data instead of on call arguments.
// It applies `where` and `select`, sets updatedAt on report writes, and restores
// everything when a transaction throws. It does NOT model row locks or concurrency.

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;
type Args = { where?: Where; data?: Row | Row[]; select?: Record<string, unknown> };

const TABLES = ['user', 'report', 'syncedTransaction', 'transaction'] as const;
type TableName = (typeof TABLES)[number];

const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : value);

const matchesValue = (value: unknown, condition: unknown): boolean => {
  if (condition === undefined) return true;
  if (condition === null || typeof condition !== 'object' || condition instanceof Date) {
    return comparable(value) === comparable(condition);
  }
  return Object.entries(condition).every(([operator, operand]) => {
    switch (operator) {
      case 'in':
        return (operand as unknown[]).includes(value);
      case 'notIn':
        return !(operand as unknown[]).includes(value);
      // As in SQL, NULL never satisfies `<> value`.
      case 'not':
        return operand === null ? value !== null : value !== null && value !== operand;
      case 'gte':
        return (value as string) >= (operand as string);
      case 'lt':
        return (value as string) < (operand as string);
      default:
        throw new Error(`fakePrisma: unsupported operator ${operator}`);
    }
  });
};

const matches = (row: Row, where: Where = {}): boolean =>
  Object.entries(where).every(([key, condition]) =>
    key === 'OR' ? (condition as Where[]).some((part) => matches(row, part)) : matchesValue(row[key], condition)
  );

const project = (row: Row, select?: Record<string, unknown>): Row =>
  select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]])) : { ...row };

export const createFakePrisma = () => {
  let tables: Record<TableName, Row[]>;
  let clock = Date.UTC(2026, 11, 1);
  let calls: string[] = [];
  let beforeTransaction: (() => void) | undefined;

  const reset = (data: Partial<Record<TableName, Row[]>> = {}) => {
    tables = structuredClone({ user: [], report: [], syncedTransaction: [], transaction: [], ...data });
    calls = [];
    beforeTransaction = undefined;
  };
  reset();

  const table = (name: TableName) => {
    const find = (where?: Where) => tables[name].filter((row) => matches(row, where));
    const write = (rows: Row[], data: Row) => {
      clock += 1;
      const given = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
      for (const row of rows) {
        Object.assign(row, given, name === 'report' ? { updatedAt: new Date(clock) } : {});
      }
      return { count: rows.length };
    };
    const first = ({ where, select }: Args) => {
      const [row] = find(where);
      return row ? project(row, select) : null;
    };

    const methods: Record<string, (args: Args) => unknown> = {
      findMany: ({ where, select }) => find(where).map((row) => project(row, select)),
      findFirst: first,
      findUnique: first,
      findUniqueOrThrow: (args) => {
        const row = first(args);
        if (!row) throw new Error('Record not found');
        return row;
      },
      updateMany: ({ where, data }) => write(find(where), data as Row),
      update: ({ where, data }) => {
        const rows = find(where);
        if (rows.length === 0) throw new Error('Record not found');
        return write(rows, data as Row);
      },
      deleteMany: ({ where }) => {
        const doomed = new Set(find(where));
        tables[name] = tables[name].filter((row) => !doomed.has(row));
        return { count: doomed.size };
      },
      create: ({ data }) => {
        tables[name].push({ ...(data as Row) });
        return data;
      },
      createMany: ({ data }) => {
        tables[name].push(...(data as Row[]).map((row) => ({ ...row })));
        return { count: (data as Row[]).length };
      },
    };

    return Object.fromEntries(
      Object.entries(methods).map(([method, run]) => [
        method,
        async (args: Args = {}) => {
          calls.push(`${name}.${method}`);
          return structuredClone(run(args));
        },
      ])
    );
  };

  const models = Object.fromEntries(TABLES.map((name) => [name, table(name)]));

  return {
    client: {
      ...models,
      $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
        beforeTransaction?.();
        calls.push('BEGIN');
        const snapshot = structuredClone(tables);
        try {
          return await run(models);
        } catch (error) {
          tables = snapshot;
          throw error;
        }
      },
    },
    reset,
    rows: (name: TableName) => tables[name],
    // Calls made so far, in order, e.g. 'report.updateMany'. BEGIN marks a transaction.
    calls: () => calls,
    // Runs once per transaction, after the checks made outside of it: a change by
    // someone else that lands between check and write.
    onBeforeTransaction: (run: () => void) => {
      beforeTransaction = run;
    },
  };
};
