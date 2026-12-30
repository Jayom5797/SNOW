// A small in-memory stand-in for the Data API client, enough for the worker's own queries:
// select, eq, in, ilike, order, limit, maybeSingle, single, insert, update, delete.
// Rows get an `id` on insert when they have none. Awaiting a query runs it, like the real client.
// `refuse(table, op, payload)` may return a message to make a write fail, like the firewall in front of the real service.
export function createFakeData(initial = {}, { refuse = null } = {}) {
  const tables = Object.fromEntries(Object.entries(initial).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]));
  const counters = {};
  const log = [];
  const from = (table) => {
    tables[table] ??= [];
    const filters = [];
    let op = "select";
    let payload = null;
    let order = null;
    let limit = Infinity;
    let wantSelect = false;
    const matches = (row) =>
      filters.every(([kind, column, value]) => {
        if (kind === "eq") return row[column] === value;
        if (kind === "in") return value.includes(row[column]);
      if (kind === "neq") return row[column] !== value;
        if (kind === "ilike") return String(row[column] ?? "").toLowerCase().includes(String(value).replace(/%/g, "").toLowerCase());
        return true;
      });
    const run = async (mode) => {
      if ((op === "insert" || op === "update") && refuse) {
        const message = refuse(table, op, payload);
        if (message) return { data: null, error: { message } };
      }
      if (op === "insert") {
        const rows = (Array.isArray(payload) ? payload : [payload]).map((row) => {
          counters[table] = (counters[table] ?? 0) + 1;
          return { id: row.id ?? `${table}-${counters[table]}`, ...row };
        });
        tables[table].push(...rows);
        log.push(["insert", table, rows.length]);
        if (!wantSelect) return { data: null, error: null };
        return { data: mode === "many" ? rows : rows[0], error: null };
      }
      if (op === "update") {
        const hit = tables[table].filter(matches);
        hit.forEach((row) => Object.assign(row, payload));
        log.push(["update", table, hit.length]);
        return { data: wantSelect ? hit : null, error: null };
      }
      if (op === "delete") {
        const keep = tables[table].filter((row) => !matches(row));
        tables[table] = keep;
        return { data: null, error: null };
      }
      let rows = tables[table].filter(matches);
      if (order) rows = [...rows].sort((a, b) => (a[order.column] > b[order.column] ? 1 : -1) * (order.ascending ? 1 : -1));
      rows = rows.slice(0, limit);
      if (mode === "one") return { data: rows[0], error: rows[0] ? null : { message: "no rows" } };
      if (mode === "maybe") return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null };
    };
    const chain = {
      select() {
        wantSelect = true;
        return chain;
      },
      eq(column, value) {
        filters.push(["eq", column, value]);
        return chain;
      },
      neq(column, value) {
        filters.push(["neq", column, value]);
        return chain;
      },
      in(column, value) {
        filters.push(["in", column, value]);
        return chain;
      },
      ilike(column, value) {
        filters.push(["ilike", column, value]);
        return chain;
      },
      order(column, { ascending = true } = {}) {
        order = { column, ascending };
        return chain;
      },
      limit(count) {
        limit = count;
        return chain;
      },
      insert(row) {
        op = "insert";
        payload = row;
        return chain;
      },
      update(patch) {
        op = "update";
        payload = patch;
        return chain;
      },
      delete() {
        op = "delete";
        return chain;
      },
      maybeSingle: () => run("maybe"),
      single: () => run("one"),
      then: (resolve, reject) => run("many").then(resolve, reject),
    };
    return chain;
  };
  return { from, tables, log };
}
