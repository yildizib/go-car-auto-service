// Historical migration suites must not silently migrate into later features.
const fs = require("node:fs");
const path = require("node:path");
const source = require("../dist/adapters/persistence/data-source.js").default;
const target = process.env.TEST_MIGRATION_TARGET;
if (!/^\d{13}$/.test(target || ""))
  throw new Error("TEST_MIGRATION_TARGET is required");
const dir = path.resolve(__dirname, "../dist/adapters/persistence/migrations");
source.setOptions({
  migrations: fs
    .readdirSync(dir)
    .filter(
      (name) => /^\d{13}-.*\.js$/.test(name) && name.slice(0, 13) <= target,
    )
    .map((name) => path.join(dir, name)),
});
module.exports = source;
