import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : entry.name.endsWith(".ts")
        ? [join(dir, entry.name)]
        : [],
  );
}

// New ORM modules allow repository creation only via the verified injected
// manager. Existing pg adapters remain outside this rule until GE-015.
function violations(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const errors: string[] = [];
  const normalized = name.replace(/\\/g, "/");
  const infra = [
    "/src/adapters/persistence/orm/runtime-sources.ts",
    "/src/adapters/persistence/orm/tenant-scope.ts",
    "/src/adapters/persistence/staff-auth/orm-scope.ts",
    "/src/adapters/persistence/platform-auth/orm-platform-scope.ts",
  ].some((path) => normalized.endsWith(path));
  const migration =
    normalized.endsWith("/src/adapters/persistence/data-source.ts") ||
    /\/src\/adapters\/persistence\/migrations\/[^/]+\.ts$/.test(normalized);
  const connectionAllowed = infra || migration;
  const managerAliases = new Set<string>();
  function isManagerAccess(node: ts.Expression): boolean {
    return (
      (ts.isPropertyAccessExpression(node) && node.name.text === "manager") ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteral(node.argumentExpression) &&
        node.argumentExpression.text === "manager")
    );
  }
  function collect(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isIdentifier(node.name) && isManagerAccess(node.initializer))
        managerAliases.add(node.name.text);
      if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const property = element.propertyName ?? element.name;
          if (
            ts.isIdentifier(element.name) &&
            property.getText(file).replace(/["']/g, "") === "manager"
          )
            managerAliases.add(element.name.text);
        }
      }
    }
    ts.forEachChild(node, collect);
  }
  collect(file);
  const staffStore = normalized.endsWith(
    "/src/adapters/persistence/staff-auth/orm-store.ts",
  );
  const platformAdapter = [
    "/src/adapters/persistence/platform-auth/orm-platform-auth.ts",
    "/src/adapters/persistence/platform-auth/orm-platform-ip-limiter.ts",
  ].some((path) => normalized.endsWith(path));
  const inOrm =
    name.includes("/orm/") ||
    name.includes("/staff-auth/orm-") ||
    name.includes("/platform-auth/orm-") ||
    name.startsWith("nested/");
  function visit(node: ts.Node): void {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const module = node.moduleSpecifier.text;
      if (
        !connectionAllowed &&
        module === "typeorm" &&
        node.importClause?.namedBindings &&
        ts.isNamedImports(node.importClause.namedBindings)
      ) {
        for (const item of node.importClause.namedBindings.elements)
          if (
            ["DataSource", "QueryRunner"].includes(
              (item.propertyName ?? item.name).text,
            )
          )
            errors.push("connection import");
      }
      if (
        !connectionAllowed &&
        module === "typeorm" &&
        node.importClause &&
        (node.importClause.name ||
          (node.importClause.namedBindings &&
            ts.isNamespaceImport(node.importClause.namedBindings)))
      )
        errors.push("connection import");
      if (!infra && module.endsWith("scoped-manager"))
        errors.push("capability import");
      if (!infra && module.endsWith("tenant-scope")) {
        const bindings = node.importClause?.namedBindings;
        if (
          !name.endsWith(".repository.ts") ||
          !bindings ||
          !ts.isNamedImports(bindings) ||
          bindings.elements.some(
            (item) =>
              !["getVerifiedRepository", "assertVerifiedManager"].includes(
                (item.propertyName ?? item.name).text,
              ),
          )
        )
          errors.push("capability import");
      }
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      (node.moduleSpecifier.text.endsWith("staff-auth/orm-scope") ||
        (node.moduleSpecifier.text.startsWith(".") &&
          resolve(dirname(normalized), node.moduleSpecifier.text).endsWith(
            "/src/adapters/persistence/staff-auth/orm-scope",
          ))) &&
      !staffStore &&
      !infra
    )
      errors.push("staff capability import");
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      (node.moduleSpecifier.text.endsWith("platform-auth/orm-platform-scope") ||
        (node.moduleSpecifier.text.startsWith(".") &&
          resolve(dirname(normalized), node.moduleSpecifier.text).endsWith(
            "/src/adapters/persistence/platform-auth/orm-platform-scope",
          ))) &&
      !platformAdapter
    )
      errors.push("platform capability import");
    if (
      !infra &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression.getText(file);
      if (
        [
          "find",
          "findOne",
          "findBy",
          "save",
          "insert",
          "update",
          "delete",
          "remove",
          "getTreeRepository",
        ].includes(method) &&
        (/\.manager$/.test(receiver) || managerAliases.has(receiver))
      )
        errors.push("global manager operation");
      if (method === "getRepository")
        errors.push("unscoped persistence operation");
      if (method === "createQueryBuilder") {
        const target = node.expression.expression;
        if (
          !ts.isCallExpression(target) ||
          !ts.isIdentifier(target.expression) ||
          (target.expression.text !== "getVerifiedRepository" &&
            !(staffStore && target.expression.text === "staffRepository") &&
            !(
              platformAdapter &&
              target.expression.text === "getPlatformRepository"
            ))
        )
          errors.push("unscoped persistence operation");
      }
      if (inOrm && ["query", "createQueryRunner"].includes(method))
        errors.push("unscoped persistence operation");
    }
    if (
      !infra &&
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression) &&
      ["getRepository", "createQueryBuilder"].includes(
        node.argumentExpression.text,
      )
    )
      errors.push("unscoped persistence operation");
    if (
      !infra &&
      ts.isBindingElement(node) &&
      ts.isIdentifier(node.name) &&
      ["getRepository", "createQueryBuilder"].includes(
        (node.propertyName ?? node.name).getText(file),
      )
    )
      errors.push("unscoped persistence operation");
    ts.forEachChild(node, visit);
  }
  visit(file);
  return errors;
}

it("enforces recursive ORM boundaries and rejects global-manager and alias bypasses", () => {
  const root = join(__dirname, "../src");
  for (const file of files(root))
    expect(violations(file, readFileSync(file, "utf8"))).toEqual([]);
  expect(
    violations(
      "nested/good.repository.ts",
      "getVerifiedRepository(manager, X).createQueryBuilder('x')",
    ),
  ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/orm/nested/tenant-scope.ts",
      "dataSource.getRepository(X)",
    ).length,
  ).toBeGreaterThan(0);
  expect(
    violations(
      "/src/adapters/http/example.ts",
      "import {DataSource as Db} from 'typeorm'; new Db({})",
    ).length,
  ).toBeGreaterThan(0);
  expect(
    violations(
      "/src/adapters/persistence/data-source.ts",
      "import {DataSource} from 'typeorm'",
    ),
  ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/migrations/123-Test.ts",
      "import {QueryRunner} from 'typeorm'",
    ),
  ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/staff-auth/evil.ts",
      "import {staffRepository} from './orm-scope'; staffRepository(manager, X).createQueryBuilder() ",
    ).length,
  ).toBeGreaterThan(0);
  for (const path of [
    "/src/adapters/persistence/platform-auth/orm-platform-auth.ts",
    "/src/adapters/persistence/platform-auth/orm-platform-ip-limiter.ts",
  ])
    expect(
      violations(
        path,
        "getPlatformRepository(manager, X).createQueryBuilder() ",
      ),
    ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/platform-auth/evil.ts",
      "import {getPlatformRepository} from './orm-platform-scope'; getPlatformRepository(manager, X).createQueryBuilder() ",
    ).length,
  ).toBeGreaterThan(0);
  expect(
    violations(
      "/src/adapters/persistence/platform-auth/nested/orm-platform-scope.ts",
      "dataSource.getRepository(X)",
    ).length,
  ).toBeGreaterThan(0);
  for (const bad of [
    "dataSource.manager.getRepository(X)",
    "const alias = dataSource.manager; alias.getRepository(X)",
    "dataSource.createQueryBuilder()",
    "dataSource.manager['getRepository'](X)",
    "dataSource.manager.save(X)",
    "const alias = dataSource.manager; alias.find(X)",
    "const {manager} = dataSource; manager.find(X)",
    "const {manager: alias} = dataSource; alias.save(X)",
    "const mgr = dataSource['manager']; mgr.find(X)",
    "const {getRepository: fetch} = dataSource.manager; fetch(X)",
    "import * as orm from 'typeorm'; new orm.DataSource({})",
    "import {DataSource as Db} from 'typeorm'; new Db({})",
    "import {useVerifiedManager as issue} from './scoped-manager'",
    "manager.query('select 1')",
    "import {staffRepository} from '../staff-auth/orm-scope'; staffRepository(manager, X).createQueryBuilder()",
  ])
    expect(violations("nested/bad.repository.ts", bad).length).toBeGreaterThan(
      0,
    );
});
