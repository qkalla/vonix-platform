// Drift audit: compares every scalar column declared in prisma/schema.prisma
// with the live information_schema of the database behind DATABASE_URL.
// Read-only — never writes, never creates migrations. Safe to run in CI or
// locally. Exit code is non-zero when drift is found so it can gate deploys.
//
// Usage (from backend/):
//   node scripts/audit-schema-drift.mjs
//   node scripts/audit-schema-drift.mjs --verbose
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";

const verbose = process.argv.includes("--verbose");
const sql = readFileSync("prisma/schema.prisma", "utf8");
const prisma = new PrismaClient();

const SCALARS = new Set([
  "String",
  "Int",
  "Float",
  "Boolean",
  "DateTime",
  "Json",
  "Decimal",
  "BigInt",
  "Bytes",
]);
const enums = new Set([...sql.matchAll(/^enum\s+(\w+)/gm)].map((m) => m[1]));

/** model name -> { table, fields: [{ name, tableColumn, type, list, optional }] } */
const models = {};
let cur = null;

for (const raw of sql.split("\n")) {
  const line = raw.replace(/\/\/.*$/, "").trim();
  const m = line.match(/^model\s+(\w+)\s*\{/);
  if (m) {
    cur = m[1];
    models[cur] = { table: cur, fields: [] };
    continue;
  }
  if (cur && line === "}") {
    cur = null;
    continue;
  }
  if (!cur || !line) continue;

  // @@map("actual_table_name") — honour physical table overrides.
  const map = line.match(/^@@map\(\s*"([^"]+)"\s*\)/);
  if (map) {
    models[cur].table = map[1];
    continue;
  }
  if (line.startsWith("@@")) continue;

  // name Type[]? | Unsupported("...")? | Unsupported("...")[]
  const f = line.match(
    /^(\w+)\s+(Unsupported\("(?:[^"\\]|\\.)*"\)|\w+)(\[\])?(\?)?(?:\s|$)/,
  );
  if (!f) continue;
  const [, name, rawType, list, opt] = f;

  const unsupported = /^Unsupported\("(.*)"\)$/.exec(rawType);
  let type = rawType;
  if (unsupported) {
    // Map Unsupported -> nearest scalar by inspecting the native type string.
    const native = unsupported[1].toLowerCase();
    type = native.includes("text") || native.includes("varchar") ||
        native.includes("char") || native.includes("citext")
      ? "String"
      : native.includes("int") || native.includes("serial")
      ? "Int"
      : native.includes("float") || native.includes("double") ||
          native.includes("real") || native.includes("numeric") ||
          native.includes("decimal")
      ? "Float"
      : native.includes("bool")
      ? "Boolean"
      : native.includes("timestamp") || native.includes("date")
      ? "DateTime"
      : native.includes("json") || native.includes("jsonb")
      ? "Json"
      : native.includes("uuid")
      ? "String"
      : "String";
  }

  // @@map on a field renames the physical column.
  const fieldMap = raw
    .replace(/\/\/.*$/, "")
    .match(/@map\(\s*"([^"]+)"\s*\)/);

  models[cur].fields.push({
    name,
    tableColumn: fieldMap ? fieldMap[1] : name,
    type,
    list: !!list,
    optional: !!opt,
  });
}

const rows = await prisma.$queryRawUnsafe(
  `SELECT table_name, column_name, data_type
     FROM information_schema.columns
    WHERE table_schema = 'public'`,
);

/** table -> Set(column) */
const live = new Map();
for (const r of rows) {
  if (!live.has(r.table_name)) live.set(r.table_name, new Set());
  live.get(r.table_name).add(r.column_name);
}

const missingTables = [];
const missingColumns = [];
const seen = new Set();

for (const [model, def] of Object.entries(models)) {
  const table = def.table;
  const cols = live.get(table);
  if (!cols) {
    missingTables.push({ model, table });
    continue;
  }
  for (const f of def.fields) {
    if (!SCALARS.has(f.type) && !enums.has(f.type)) continue; // relation field
    const key = `${table}.${f.tableColumn}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!cols.has(f.tableColumn)) {
      missingColumns.push({
        model,
        field: f.name,
        table,
        column: f.tableColumn,
        type: f.type + (f.list ? "[]" : "") + (f.optional ? "?" : ""),
      });
    }
  }
  if (verbose) {
    console.log(`OK ${model} -> ${table} (${def.fields.length} scalar fields)`);
  }
}

for (const t of missingTables) {
  console.log(`MISSING TABLE  ${t.model}  (expected table "${t.table}")`);
}
for (const c of missingColumns) {
  console.log(
    `MISSING COLUMN  ${c.model}.${c.field}  ${c.type}  ` +
      `(expected ${c.table}.${c.column})`,
  );
}

const total = missingTables.length + missingColumns.length;
console.log(
  `\nAudited ${Object.keys(models).length} model(s) against ${live.size} live table(s).`,
);
console.log(
  total === 0
    ? "0 drift — schema.prisma matches the live database."
    : `${total} missing column(s)/table(s) — create a migration to reconcile.`,
);

await prisma.$disconnect();
process.exit(total === 0 ? 0 : 1);
