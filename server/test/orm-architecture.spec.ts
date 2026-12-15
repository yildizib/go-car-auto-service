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

// Runtime adapters use verified TypeORM scopes. Offline provisioners and
// migrations are the only direct PostgreSQL connection exceptions; fixed
// parameterized SQL remains manually reviewed in SQL-EXCEPTIONS.md.
function violations(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const errors: string[] = [];
  const normalized = name.replace(/\\/g, "/");
  const infra = [
    "/src/adapters/persistence/orm/runtime-sources.ts",
    "/src/adapters/persistence/orm/runtime-entities.ts",
    "/src/adapters/persistence/orm/tenant-scope.ts",
    "/src/adapters/persistence/staff-auth/orm-scope.ts",
    "/src/adapters/persistence/platform-auth/orm-platform-scope.ts",
    "/src/adapters/persistence/support-read/orm-support-read.ts",
    "/src/adapters/persistence/support-sessions/orm-support-sessions.ts",
    "/src/adapters/persistence/platform-tenants/orm-platform-directory.ts",
  ].some((path) => normalized.endsWith(path));
  const permissionSecurity = normalized.endsWith(
    "/src/adapters/persistence/permissions/orm-permission-security.ts",
  );
  const permissionRepository = normalized.endsWith(
    "/src/adapters/persistence/permissions/orm-permission-repository.ts",
  );
  const customerRepository = normalized.endsWith(
    "/src/adapters/persistence/customer/customer.repository.ts",
  );
  const vehicleRepository = normalized.endsWith(
    "/src/adapters/persistence/vehicle/vehicle.repository.ts",
  );
  const appointmentRepository = normalized.endsWith(
    "/src/adapters/persistence/appointment/appointment.repository.ts",
  );
  const intakeRepository = normalized.endsWith(
    "/src/adapters/persistence/intake/intake.repository.ts",
  );
  const visitRepository = normalized.endsWith(
    "/src/adapters/persistence/visit/visit.repository.ts",
  );
  const serviceHistoryRepository = normalized.endsWith(
    "/src/adapters/persistence/history/service-history.repository.ts",
  );
  const templateRepository = normalized.endsWith(
    "/src/adapters/persistence/templates/template.repository.ts",
  );
  const operationRepository = normalized.endsWith(
    "/src/adapters/persistence/operations/operation.repository.ts",
  );
  const operationScope = normalized.endsWith(
    "/src/adapters/persistence/operations/scoped-operations.ts",
  );
  const auditRepository = normalized.endsWith(
    "/src/adapters/persistence/audit-inspection/audit.repository.ts",
  );
  const mediaScope = normalized.endsWith(
    "/src/adapters/persistence/media/orm-media-scope.ts",
  );
  const mediaCatalog = [
    "/src/adapters/persistence/media/orm-media-catalog.ts",
    "/src/adapters/persistence/media/orm-visit-media-upload-catalog.ts",
  ].some((path) => normalized.endsWith(path));
  const visitMediaCatalog = normalized.endsWith(
    "/src/adapters/persistence/media/orm-visit-media-upload-catalog.ts",
  );
  const visitMediaScope = normalized.endsWith(
    "/src/adapters/persistence/media/scoped-visit-media.ts",
  );
  const mediaWorker = normalized.endsWith(
    "/src/adapters/persistence/media/orm-media-worker.ts",
  );
  const contextStore = normalized.endsWith(
    "/src/adapters/persistence/staff-context/store.ts",
  );
  const contextWrite = normalized.endsWith(
    "/src/adapters/persistence/staff-context/write.ts",
  );
  const contextRead = normalized.endsWith(
    "/src/adapters/persistence/staff-context/read.ts",
  );
  const tenantUsers = normalized.endsWith(
    "/src/adapters/persistence/tenant-users/tenant-users.repository.ts",
  );
  const tenantAdministration = normalized.endsWith(
    "/src/adapters/persistence/tenant-administration/scoped-roles-locations.ts",
  );
  const migration =
    normalized.endsWith("/src/adapters/persistence/data-source.ts") ||
    /\/src\/adapters\/persistence\/migrations\/[^/]+\.ts$/.test(normalized);
  const offlineProvisioner = [
    "/src/adapters/persistence/provision-tenant-role.ts",
    "/src/adapters/persistence/provision-support-role.ts",
    "/src/adapters/persistence/provision-support-lifecycle-role.ts",
    "/src/adapters/persistence/provision-directory-role.ts",
    "/src/adapters/persistence/staff-auth/provision-staff-role.ts",
    "/src/adapters/persistence/media/provision-media-worker-role.ts",
    "/src/adapters/persistence/platform-auth/provision-platform-auth-role.ts",
    "/src/adapters/persistence/platform-auth/provision-platform-admin.ts",
  ].some((path) => normalized.endsWith(path));
  const reconciliationCli = normalized.endsWith(
    "/src/adapters/media/reconcile.ts",
  );
  const operatorProvisioner = normalized.endsWith(
    "/src/adapters/persistence/platform-auth/provision-platform-admin.ts",
  );
  const health = normalized.endsWith(
    "/src/adapters/persistence/postgres-health.ts",
  );
  const connectionAllowed =
    infra || migration || offlineProvisioner || reconciliationCli || health;
  const platformCommandPort = normalized.endsWith(
    "/src/application/platform-auth/platform-auth.ts",
  );
  const platformCommands = new Set([
    "lockAccount",
    "recordPasswordFailure",
    "clearPasswordFailures",
    "createChallenge",
    "lockChallenge",
    "recordChallengeFailure",
    "recordMfaFailure",
    "acceptMfa",
    "consumeChallenge",
    "createSession",
    "lockRefreshSession",
    "rotateSession",
    "findAccessSession",
    "lockAccessSession",
    "revokeSession",
  ]);
  const managerAliases = new Set<string>();
  let hasFixedLockImport = false;
  let lockShadowed = false;
  function isManagerAccess(node: ts.Expression): boolean {
    return (
      (ts.isPropertyAccessExpression(node) && node.name.text === "manager") ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteral(node.argumentExpression) &&
        node.argumentExpression.text === "manager")
    );
  }
  function collect(node: ts.Node): void {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "./media-lock"
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        hasFixedLockImport = bindings.elements.some(
          (item) => item.name.text === "lockSql" && !item.propertyName,
        );
    }
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node)) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "lockSql"
    )
      lockShadowed = true;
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
  const staffBootstrap = normalized.endsWith("/src/main.ts");
  const platformBootstrap = normalized.endsWith("/src/main.ts");
  const platformAdapter = [
    "/src/adapters/persistence/platform-auth/orm-platform-auth.ts",
    "/src/adapters/persistence/platform-auth/orm-platform-ip-limiter.ts",
  ].some((path) => normalized.endsWith(path));
  const inOrm =
    name.includes("/orm/") ||
    name.includes("/staff-auth/orm-") ||
    name.includes("/platform-auth/orm-") ||
    name.includes("/permissions/orm-") ||
    name.includes("/media/orm-") ||
    name.startsWith("nested/");
  function visit(node: ts.Node): void {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const module = node.moduleSpecifier.text;
      if (module.includes("/test/legacy"))
        errors.push("production legacy import");
      if (module === "pg" && !offlineProvisioner)
        errors.push("legacy connection import");
      if (module.endsWith("/create-pool") || module === "create-pool")
        errors.push("legacy connection import");
      if (
        !offlineProvisioner &&
        !migration &&
        (module.endsWith("/provision-tenant-role") ||
          module.endsWith("/provision-support-role") ||
          module.endsWith("/provision-directory-role") ||
          module.endsWith("/provision-staff-role") ||
          module.endsWith("/provision-media-worker-role") ||
          module.endsWith("/provision-platform-auth-role") ||
          module.endsWith("/provision-platform-admin") ||
          module.endsWith("/persistence/data-source"))
      )
        errors.push("offline capability import");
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
        const allowed = permissionSecurity
          ? ["assertVerifiedManager"]
          : mediaScope
            ? ["assertVerifiedManager", "withOrmTenantTransactionOutcome"]
            : contextWrite
              ? ["assertStaffSession", "withOrmTenantTransaction"]
              : contextRead
                ? ["staffReadAllowed", "withOrmTenantTransaction"]
                : tenantUsers
                  ? [
                      "getVerifiedRepository",
                      "createTenantUserIdentity",
                      "resetTenantUserIdentity",
                    ]
                  : tenantAdministration
                    ? [
                        "getVerifiedRepository",
                        "readTenantSettings",
                        "updateTenantSettings",
                        "TenantSettingsRow",
                      ]
                    : operationScope
                      ? ["assertStaffSession"]
                      : visitMediaCatalog || visitMediaScope
                        ? ["getVerifiedRepository", "assertStaffSession"]
                        : permissionRepository || mediaCatalog
                          ? ["getVerifiedRepository"]
                          : name.endsWith(".repository.ts")
                            ? ["getVerifiedRepository", "assertVerifiedManager"]
                            : [];
        if (
          !bindings ||
          !ts.isNamedImports(bindings) ||
          bindings.elements.some(
            (item) => !allowed.includes((item.propertyName ?? item.name).text),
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
      !contextStore &&
      !staffBootstrap &&
      !infra
    )
      errors.push("staff capability import");
    if (
      contextStore &&
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.endsWith("staff-auth/orm-scope")
    ) {
      const bindings = node.importClause?.namedBindings;
      if (
        !bindings ||
        !ts.isNamedImports(bindings) ||
        bindings.elements.some(
          (item) =>
            !["staffContextStatement", "withStaffTransaction"].includes(
              (item.propertyName ?? item.name).text,
            ),
        )
      )
        errors.push("staff capability import");
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      (node.moduleSpecifier.text.endsWith("platform-auth/orm-platform-scope") ||
        (node.moduleSpecifier.text.startsWith(".") &&
          resolve(dirname(normalized), node.moduleSpecifier.text).endsWith(
            "/src/adapters/persistence/platform-auth/orm-platform-scope",
          ))) &&
      !platformAdapter &&
      !platformBootstrap &&
      !infra
    )
      errors.push("platform capability import");
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const module = node.moduleSpecifier.text;
      if (
        module.endsWith("orm-permission-security") &&
        !permissionRepository &&
        !customerRepository &&
        !vehicleRepository &&
        !appointmentRepository &&
        !intakeRepository &&
        !visitRepository &&
        !templateRepository &&
        !operationRepository &&
        !auditRepository &&
        !mediaCatalog &&
        !visitMediaScope &&
        !permissionSecurity &&
        !(
          serviceHistoryRepository &&
          node.importClause?.namedBindings &&
          ts.isNamedImports(node.importClause.namedBindings) &&
          node.importClause.namedBindings.elements.every(
            (item) =>
              (item.propertyName ?? item.name).text === "permissionAllowed",
          )
        )
      )
        errors.push("permission capability import");
      if (module.endsWith("orm-media-scope") && !mediaCatalog && !mediaScope)
        errors.push("media capability import");
    }
    if (
      mediaWorker &&
      ts.isNewExpression(node) &&
      (!ts.isIdentifier(node.expression) ||
        !["WeakSet", "Error"].includes(node.expression.text))
    )
      errors.push("connection construction");
    if (
      !offlineProvisioner &&
      !migration &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ["query", "createQueryRunner"].includes(node.expression.name.text) &&
      !infra &&
      !(
        health &&
        (node.expression.name.text === "createQueryRunner" ||
          (ts.isStringLiteral(node.arguments[0]) &&
            node.arguments[0].text === "SELECT 1"))
      ) &&
      !mediaWorker &&
      !mediaScope &&
      !permissionSecurity &&
      !(
        platformCommandPort &&
        node.expression.name.text === "query" &&
        node.expression.expression.getText(file) === "c" &&
        ts.isStringLiteral(node.arguments[0]) &&
        platformCommands.has(node.arguments[0].text)
      )
    )
      errors.push("unscoped persistence operation");
    if (
      !infra &&
      !offlineProvisioner &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression.getText(file);
      if (
        [
          "find",
          "findOne",
          "findOneBy",
          "findBy",
          "save",
          "insert",
          "update",
          "delete",
          "remove",
          "getTreeRepository",
          "exists",
          "exist",
          "count",
          "findAndCount",
          "findAndCountBy",
          "upsert",
          "increment",
          "decrement",
          "softDelete",
          "restore",
          "preload",
          "merge",
          "clear",
        ].includes(method) &&
        (/\.manager$/.test(receiver) || managerAliases.has(receiver))
      )
        errors.push("global manager operation");
      if (!offlineProvisioner && method === "getRepository")
        errors.push("unscoped persistence operation");
      if (!offlineProvisioner && method === "createQueryBuilder") {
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
      if (inOrm && ["query", "createQueryRunner"].includes(method)) {
        const fixedTenantQuery =
          (permissionSecurity || mediaScope) &&
          method === "query" &&
          receiver === "manager";
        const workerQuery =
          mediaWorker &&
          ((method === "query" && receiver === "runner") ||
            (method === "createQueryRunner" &&
              receiver === "this.source.dataSource"));
        if (!fixedTenantQuery && !workerQuery)
          errors.push("unscoped persistence operation");
        if (method === "query" && (fixedTenantQuery || workerQuery)) {
          const sql = node.arguments[0];
          const fixed =
            sql &&
            (ts.isStringLiteral(sql) ||
              ts.isNoSubstitutionTemplateLiteral(sql) ||
              ((mediaScope || mediaWorker) &&
                ts.isIdentifier(sql) &&
                sql.text === "lockSql" &&
                hasFixedLockImport &&
                !lockShadowed));
          if (!fixed) errors.push("dynamic native SQL");
        }
      }
      if (
        !offlineProvisioner &&
        !infra &&
        method === "transaction" &&
        (receiver === "dataSource" ||
          receiver === "source.dataSource" ||
          /\.dataSource$/.test(receiver))
      )
        errors.push("transaction escape");
    }
    if (
      operatorProvisioner &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "query" &&
      (!node.arguments[0] ||
        (!ts.isStringLiteral(node.arguments[0]) &&
          !ts.isNoSubstitutionTemplateLiteral(node.arguments[0])))
    )
      errors.push("dynamic native SQL");
    if (
      !infra &&
      ts.isCallExpression(node) &&
      ts.isElementAccessExpression(node.expression) &&
      ts.isStringLiteral(node.expression.argumentExpression) &&
      ["query", "createQueryRunner"].includes(
        node.expression.argumentExpression.text,
      )
    )
      errors.push("unscoped persistence operation");
    if (
      !reconciliationCli &&
      !offlineProvisioner &&
      ((ts.isStringLiteral(node) &&
        /MEDIA_WORKER_(DATABASE_URL|DB_ROLE|DB_PASSWORD)/.test(node.text)) ||
        (ts.isPropertyAccessExpression(node) &&
          /MEDIA_WORKER_(DATABASE_URL|DB_ROLE|DB_PASSWORD)/.test(
            node.name.text,
          )))
    )
      errors.push("worker credential leakage");
    if (
      !reconciliationCli &&
      !infra &&
      ts.isIdentifier(node) &&
      node.text === "createWorkerSource"
    )
      errors.push("worker source leakage");
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === "pg"
    )
      errors.push("legacy connection import");
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === "pg"
    )
      errors.push("legacy connection import");
    if (
      !infra &&
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression) &&
      [
        "getRepository",
        "createQueryBuilder",
        "query",
        "createQueryRunner",
      ].includes(node.argumentExpression.text)
    )
      errors.push("unscoped persistence operation");
    if (
      !infra &&
      ts.isBindingElement(node) &&
      ts.isIdentifier(node.name) &&
      [
        "getRepository",
        "createQueryBuilder",
        "query",
        "createQueryRunner",
      ].includes((node.propertyName ?? node.name).getText(file))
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
      "/src/adapters/persistence/provision-tenant-role.ts",
      "import {Client} from 'pg'; new Client({})",
    ),
  ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/postgres-health.ts",
      "runner.query('SELECT 1'); source.dataSource.createQueryRunner()",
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
  expect(
    violations(
      "/src/adapters/persistence/staff-context/store.ts",
      "import {staffContextStatement, withStaffTransaction} from '../staff-auth/orm-scope'",
    ),
  ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/staff-context/store.ts",
      "import {staffRepository} from '../staff-auth/orm-scope'",
    ).length,
  ).toBeGreaterThan(0);
  expect(
    violations(
      "/src/adapters/persistence/staff-context/write.ts",
      "import {assertStaffSession, withOrmTenantTransaction} from '../orm/tenant-scope'",
    ),
  ).toEqual([]);
  expect(
    violations(
      "/src/adapters/persistence/staff-context/write.ts",
      "manager.query(userSql)",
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
  for (const [path, code] of [
    [
      "/src/adapters/persistence/permissions/orm-permission-security.ts",
      "manager.query('fixed')",
    ],
    [
      "/src/adapters/persistence/media/orm-media-scope.ts",
      "manager.query('fixed')",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "runner.query('fixed'); this.source.dataSource.createQueryRunner()",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "getVerifiedRepository(manager, X).createQueryBuilder()",
    ],
  ])
    expect(violations(path, code)).toEqual([]);
  for (const [path, code] of [
    [
      "/src/adapters/persistence/media/evil.ts",
      "import {lockMediaKey} from './orm-media-scope'",
    ],
    [
      "/src/adapters/persistence/permissions/evil.ts",
      "import {permissionAllowed} from './orm-permission-security'",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "manager.query('select 1')",
    ],
    [
      "/src/adapters/persistence/media/orm-media-scope.ts",
      "dataSource.getRepository(X)",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "dataSource.getRepository(X)",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "manager.query('select 1')",
    ],
    [
      "/src/adapters/persistence/media/orm-media-scope.ts",
      "import {withOrmTenantTransaction} from '../orm/tenant-scope'",
    ],
    [
      "/src/adapters/persistence/media/orm-media-scope.ts",
      "manager.query(userSql)",
    ],
    [
      "/src/adapters/persistence/permissions/orm-permission-security.ts",
      "manager.query(userSql)",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "runner.query(userSql)",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "import {lockSql} from './media-lock'; function f(lockSql){runner.query(lockSql)}",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "new DataSource({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "import {DataSource as Db} from 'typeorm'; new Db({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "import {DataSource as Error} from 'typeorm'; new Error({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "import {DataSource as WeakSet} from 'typeorm'; new WeakSet({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "import orm from 'typeorm'; new orm.DataSource({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "import * as orm from 'typeorm'; new orm.DataSource({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "import {Pool as DbPool} from 'pg'; new DbPool({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "import pg from 'pg'; new pg.Pool({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "import * as pg from 'pg'; new pg.Pool({})",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "import {createPool as open} from '../create-pool'; open('postgresql://example')",
    ],
    [
      "/src/adapters/persistence/media/orm-media-catalog.ts",
      "import {Pool} from 'pg'; new Pool({})",
    ],
    [
      "/src/adapters/persistence/provision-unreviewed-role.ts",
      "import {Client} from 'pg'; new Client({})",
    ],
    [
      "/src/main.ts",
      "import {createPool} from './adapters/persistence/create-pool'; createPool(url)",
    ],
    [
      "/src/main.ts",
      "import {createWorkerSource} from './adapters/persistence/orm/runtime-sources'; createWorkerSource(url, role)",
    ],
    ["/src/main.ts", "const url = process.env.MEDIA_WORKER_DATABASE_URL"],
    [
      "/src/adapters/persistence/orm/evil.ts",
      "dataSource.transaction(async manager => manager.find(X))",
    ],
    [
      "/src/adapters/persistence/platform-auth/provision-platform-admin.ts",
      "manager.query(userSql)",
    ],
    [
      "/src/adapters/http/evil.ts",
      "import { PostgresMediaCatalog } from '../../../test/legacy/media/postgres-media-catalog'",
    ],
    [
      "/src/adapters/http/evil.ts",
      "import { provisionPlatformAdmin } from '../persistence/platform-auth/provision-platform-admin'",
    ],
    [
      "/src/adapters/persistence/evil.ts",
      "runner.query('DELETE FROM customer')",
    ],
    ["/src/main.ts", "runner.query('SELECT * FROM tenant')"],
    ["/src/adapters/http/evil.ts", "runner.query('SELECT * FROM tenant')"],
    [
      "/src/application/platform-auth/platform-auth.ts",
      "c.query('SELECT * FROM tenant')",
    ],
    [
      "/src/application/platform-auth/platform-auth.ts",
      "c.query(userProvidedCommand)",
    ],
    ["/src/adapters/persistence/evil.ts", "runner.createQueryRunner()"],
    ["/src/adapters/persistence/evil.ts", "require('pg')"],
    ["/src/adapters/persistence/evil.ts", "import('pg')"],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "this.source.dataSource['createQueryRunner']()",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "runner['query'](userSql)",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "const {query} = runner; query(userSql)",
    ],
    [
      "/src/adapters/persistence/media/orm-media-worker.ts",
      "const {createQueryRunner} = this.source.dataSource; createQueryRunner()",
    ],
    ["nested/bad.repository.ts", "dataSource.manager.exists(X)"],
  ]) {
    const found = violations(path, code);
    if (!found.length) throw new Error(`Architecture guard bypass: ${code}`);
    expect(found.length).toBeGreaterThan(0);
  }
  for (const bad of [
    "dataSource.manager.getRepository(X)",
    "const alias = dataSource.manager; alias.getRepository(X)",
    "dataSource.createQueryBuilder()",
    "dataSource.manager['getRepository'](X)",
    "dataSource.manager.save(X)",
    "dataSource.manager.findOneBy(X)",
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
