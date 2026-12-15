import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { DataSource, EntityManager } from "typeorm";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import {
  createTemplate,
  createRevision,
  editRevision,
  transitionRevision,
} from "../src/adapters/persistence/templates/template.repository";
import { OperationRepository } from "../src/adapters/persistence/operations/operation.repository";
import { permissionAllowed } from "../src/adapters/persistence/permissions/orm-permission-security";
import {
  OperationInvalid,
  OperationService,
} from "../src/application/operations/service";
import { configureApp } from "../src/app";
import { OperationsModule } from "../src/adapters/http/operations/module";
import { VisitTimelineModule } from "../src/adapters/http/visit-timeline/module";
import { ScopedOperations } from "../src/adapters/persistence/operations/scoped-operations";
import { ScopedVisitTimeline } from "../src/adapters/persistence/visit/visit-timeline.repository";
import { VisitTimelineService } from "../src/application/visit-timeline/service";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import { hashPassword } from "../src/domain/staff-auth/password";
import {
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";

describe("operation persistence", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let staff: DataSource | undefined;
  let app: INestApplication | undefined;
  let source: ScopedDataSource<"tenant">;
  let visit: string;
  let freeVisit: string;
  const staffRole = `operations_staff_${randomBytes(8).toString("hex")}`;
  let staffRoleCreated = false;
  const draft = {
    title: { tr: "Bakım", en: "Service", es: "Servicio" },
    suggestAtKm: 5000,
    items: [
      { tr: "Fren", en: "Brake", es: "Freno" },
      { tr: "Yağ", en: "Oil", es: "Aceite" },
    ],
  };
  const tx = <T>(
    action: string,
    work: (m: EntityManager) => Promise<T>,
    write = true,
    actor?: string,
    location?: string,
  ) =>
    withOrmTenantTransaction(
      source,
      {
        tenantId: f.a.id,
        actorId: actor ?? f.a.actor,
        requestId: randomUUID(),
        ...(write
          ? { write: { action, locationId: location ?? f.a.location } }
          : {}),
      },
      work,
    );
  const repo = (m: EntityManager, location = f.a.location) =>
    new OperationRepository(m, f.a.id, location, async () => {});
  jest.setTimeout(60000);
  beforeEach(async () => {
    if (!process.env.TEST_DATABASE_URL)
      throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL);
    db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    source = { role: "tenant", dataSource: db };
    const q = f.owner;
    await q.startTransaction();
    try {
      await q.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      const customer = (
        await q.query(
          "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Test','Customer','1','active',now(),$2) RETURNING id",
          [f.a.id, f.a.actor],
        )
      )[0].id;
      const vehicle = (
        await q.query(
          "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'OPER','OPER','active',now(),$2) RETURNING id",
          [f.a.id, f.a.actor],
        )
      )[0].id;
      await q.query(
        "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [f.a.id, vehicle, customer, f.a.actor],
      );
      const user = (
        await q.query("SELECT app_user_id FROM actor WHERE id=$1", [f.a.actor])
      )[0].app_user_id;
      await q.query(
        "INSERT INTO membership_location(tenant_id,membership_id,location_id,created_at,created_by) SELECT $1,id,$2,now(),$3 FROM tenant_membership WHERE tenant_id=$1 AND user_id=$4",
        [f.a.id, f.a.otherLocation, f.a.actor, user],
      );
      const makeVisit = async () => {
        const [row] = await q.query(
          "INSERT INTO service_visit(tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Test','OPER',1,'work','open',now(),$5) RETURNING id",
          [f.a.id, f.a.location, customer, vehicle, f.a.actor],
        );
        await q.query(
          "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Test','1',$3,now(),$4)",
          [f.a.id, row.id, user, f.a.actor],
        );
        return row.id as string;
      };
      visit = await makeVisit();
      freeVisit = await makeVisit();
      await q.commitTransaction();
    } catch (error) {
      await q.rollbackTransaction();
      throw error;
    }
  });
  afterEach(async () => {
    if (app) await app.close();
    if (staff?.isInitialized) await staff.destroy();
    if (db?.isInitialized) await db.destroy();
    if (f && staffRoleCreated)
      await f.owner.query(
        `DROP OWNED BY "${staffRole}"; DROP ROLE "${staffRole}"`,
      );
    if (f) await f.cleanup();
    app = undefined;
    staff = undefined;
    staffRoleCreated = false;
  });

  it("manages operations and restores voided operations and parts through restricted PostgreSQL HTTP", async () => {
    const url = process.env.TEST_DATABASE_URL!;
    const dbPassword = "StaffTestPassword1234";
    const userPassword = "ExamplePassword123!";
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${f.schema}`,
          STAFF_AUTH_DB_ROLE: staffRole,
          STAFF_AUTH_DB_PASSWORD: dbPassword,
          TENANT_DB_PASSWORD: "TenantTestPassword1234",
        },
        stdio: "pipe",
      },
    );
    staffRoleCreated = true;
    const login = new URL(url);
    login.username = staffRole;
    login.password = dbPassword;
    staff = new DataSource({
      type: "postgres",
      url: login.toString(),
      entities: [...runtimeEntities.staff],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await staff.initialize();
    const staffSource = { role: "staff" as const, dataSource: staff };
    const auth = new StaffAuthService(
      new OrmStaffAuthStore(staffSource, staffRole),
      new OrmStaffAuthAudit(staffSource, staffRole, f.system),
    );
    const context = new StaffContextService(
      auth,
      new OrmStaffContextStore(staffSource, staffRole),
    );
    const module = await Test.createTestingModule({
      imports: [
        OperationsModule.register(
          new OperationService(new ScopedOperations(context, source)),
        ),
        VisitTimelineModule.register(
          new VisitTimelineService(new ScopedVisitTimeline(context, source)),
        ),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, "127.0.0.1");

    const { owner } = f;
    await owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.a.id, f.system, randomUUID(), new Date().toISOString()],
    );
    await owner.query(
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name IN ('fixture-A','reader-A','fixture-B')",
      [await hashPassword(userPassword), f.system],
    );
    const token = async (user: string) =>
      (await auth.signIn(user, userPassword, randomUUID())).accessToken;
    const worker = await token("reader-A");
    const admin = await token("fixture-A");
    const foreign = await token("fixture-B");
    const grant = (key: string) =>
      owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    const selected = (
      r: request.Test,
      bearer = worker,
      tenant = f.a.id,
      location = f.a.location,
    ) =>
      r
        .set("Authorization", `Bearer ${bearer}`)
        .set("X-Tenant-Id", tenant)
        .set("X-Location-Id", location);
    const http = request(app.getHttpServer());
    const base = `/api/v1/visits/${freeVisit}`;
    const operations = `${base}/operations`;
    const createBody = {
      kind: "free",
      title: "  Wheel repair ",
      note: "\tRepaired rim\n",
    };
    await grant("visit.read");
    await selected(http.post(operations)).send(createBody).expect(403);
    await grant("operation.create");
    await selected(http.post(operations)).send({ revisionId: "1" }).expect(403);
    await selected(http.post(operations), admin, f.a.id, f.a.otherLocation)
      .send(createBody)
      .expect(403);
    await selected(http.post(operations), foreign, f.b.id, f.b.location)
      .send(createBody)
      .expect(404);
    const created = await selected(http.post(operations))
      .send(createBody)
      .expect(201);
    expect(created.body).toMatchObject({
      operation: {
        id: expect.stringMatching(/^[1-9]\d*$/),
        kind: "free",
        title: "Wheel repair",
        note: "Repaired rim",
        templateRevisionId: null,
        version: "1",
        createdBy: f.a.readerActor,
        createdAt: expect.stringMatching(/Z$/),
        updatedBy: null,
      },
      items: [],
    });
    const operationId = created.body.operation.id;
    const detail = `${operations}/${operationId}`;
    const parts = `${detail}/parts`;
    const partBody = { name: "  Seal ", code: " S-1 ", quantity: "2.5" };
    await selected(http.post(parts)).send(partBody).expect(403);
    const edit = {
      version: "1",
      title: " Wheel resealed ",
      note: " Verified seal ",
    };
    await selected(http.patch(detail)).send(edit).expect(403);
    await grant("operation.update_open");
    await selected(http.patch(detail)).send({ version: "1" }).expect(400);
    await selected(http.patch(detail), admin, f.a.id, f.a.otherLocation)
      .send(edit)
      .expect(403);
    await selected(http.patch(`${detail}/items/1`))
      .send({ operationVersion: "1", version: "1", status: "done" })
      .expect(403);
    await selected(http.get(operations)).expect(200, {
      items: [created.body.operation],
    });
    await selected(http.get(detail)).expect(200, created.body);

    const savedByWorker = await selected(http.patch(detail))
      .send(edit)
      .expect(200);
    expect(savedByWorker.body.operation).toMatchObject({
      title: "Wheel resealed",
      note: "Verified seal",
      version: "2",
      updatedBy: f.a.readerActor,
    });
    const race = await Promise.all(
      ["First revision", "Second revision"].map((title) =>
        selected(http.patch(detail), admin).send({
          ...edit,
          version: "2",
          title,
        }),
      ),
    );
    expect(race.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = race.find(({ status }) => status === 200)!;
    expect(winner.body).toMatchObject({
      operation: {
        version: "3",
        updatedBy: f.a.actor,
        updatedAt: expect.stringMatching(/Z$/),
      },
      items: [],
    });
    await selected(http.get(detail)).expect(200, winner.body);
    await selected(http.get(detail), foreign, f.b.id, f.b.location).expect(404);

    const changes = await owner.query(
      "SELECT action, created_by, visit_id, before_data, after_data FROM audit_event WHERE subject_type='service_operation' AND subject_id=$1 ORDER BY id",
      [operationId],
    );
    expect(changes).toMatchObject([
      {
        action: "operation.create",
        created_by: f.a.readerActor,
        visit_id: freeVisit,
        after_data: { title: "Wheel repair", note: "Repaired rim" },
      },
      {
        action: "operation.update_open",
        created_by: f.a.readerActor,
        before_data: { note: "Repaired rim" },
        after_data: { note: "Verified seal" },
      },
      {
        action: "operation.update_open",
        created_by: f.a.actor,
        before_data: { title: "Wheel resealed" },
        after_data: { title: winner.body.operation.title },
      },
    ]);
    const timeline = await selected(http.get(`${base}/timeline`), admin).expect(
      200,
    );
    for (const [event, action, actorName] of [
      [created, "operation.create", "Reader"],
      [winner, "operation.update_open", "A"],
    ] as const) {
      const requestId = event.headers["x-request-id"];
      expect(timeline.body.items).toContainEqual(
        expect.objectContaining({
          requestId,
          actorName,
          eventCount: 1,
          eventTypes: [{ action, subjectType: "service_operation" }],
        }),
      );
      const eventDetail = await selected(
        http.get(`${base}/timeline/${requestId}`),
        admin,
      ).expect(200);
      expect(eventDetail.body.events[0]).toMatchObject({
        before: {},
        after: {},
      });
    }

    await selected(http.post(parts))
      .send({ ...partBody, quantity: "0.00" })
      .expect(400);
    await selected(http.post(parts))
      .send({ ...partBody, quantity: "Infinity" })
      .expect(400);
    await selected(http.post(parts), admin, f.a.id, f.a.otherLocation)
      .send(partBody)
      .expect(403);
    await selected(http.post(parts), foreign, f.b.id, f.b.location)
      .send(partBody)
      .expect(404);
    const part = await selected(http.post(parts)).send(partBody).expect(201);
    expect(part.body).toMatchObject({
      operationId,
      name: "Seal",
      code: "S-1",
      quantity: "2.5",
      version: "1",
      createdBy: f.a.readerActor,
      createdAt: expect.stringMatching(/Z$/),
      updatedBy: null,
    });
    await selected(http.get(parts), admin, f.a.id, f.a.otherLocation).expect(
      200,
      { items: [part.body] },
    );
    await selected(http.get(`${parts}?limit=1&offset=1`)).expect(200, {
      items: [],
    });
    await selected(http.get(`${parts}?limit=0`)).expect(400);
    const partPath = `${parts}/${part.body.id}`;
    const editedPart = await selected(http.patch(partPath))
      .send({ version: "1", name: "Replacement seal", quantity: "1" })
      .expect(200);
    expect(editedPart.body).toMatchObject({
      name: "Replacement seal",
      code: null,
      quantity: "1",
      version: "2",
      updatedBy: f.a.readerActor,
    });
    await selected(http.patch(partPath))
      .send({ version: "1", ...partBody })
      .expect(409);
    await selected(http.post(`${partPath}/void`))
      .send({ version: "2" })
      .expect(403);
    const trash = "/api/v1/trash/operation-parts";
    const trashedPart = `${trash}/${part.body.id}`;
    const restore = `${trashedPart}/restore`;
    const operationTrash = "/api/v1/trash/operations";
    const trashedOperation = `${operationTrash}/${operationId}`;
    const restoreOperation = `${trashedOperation}/restore`;
    const voidOperation = `${detail}/void`;
    await http.get(operationTrash).expect(401);
    await http.get(trashedOperation).expect(401);
    await http.post(restoreOperation).send({ version: "4" }).expect(401);
    await http.post(voidOperation).send({ version: "3" }).expect(401);
    await selected(http.post(voidOperation)).send({ version: "3" }).expect(403);
    await selected(http.get(operationTrash)).expect(403);
    await http.get(trash).expect(401);
    await http.get(trashedPart).expect(401);
    await http.post(restore).send({ version: "3" }).expect(401);
    await selected(http.get(trash)).expect(403);
    await grant("trash.read");
    await selected(http.get(operationTrash)).expect(403);
    await selected(http.get(trash)).expect(403);
    await grant("operation.void_open");
    await selected(http.get(trashedPart)).expect(404);
    const voidedPart = await selected(http.post(`${partPath}/void`))
      .send({ version: "2" })
      .expect(200, { id: part.body.id, version: "3" });
    await selected(http.get(parts)).expect(200, { items: [] });
    await selected(http.patch(partPath))
      .send({ version: "3", ...partBody })
      .expect(404);
    const partEvents = await owner.query(
      "SELECT action, created_by, visit_id FROM audit_event WHERE subject_type='operation_part' AND subject_id=$1 ORDER BY id",
      [part.body.id],
    );
    expect(partEvents).toEqual(
      ["operation.part.add", "operation.part.edit", "delete"].map((action) => ({
        action,
        created_by: f.a.readerActor,
        visit_id: freeVisit,
      })),
    );

    const deleted = await selected(http.get(trashedPart)).expect(200);
    expect(deleted.body).toMatchObject({
      id: part.body.id,
      operationId,
      visitId: freeVisit,
      locationId: f.a.location,
      version: "3",
      deletedAt: expect.stringMatching(/Z$/),
      deletedBy: f.a.readerActor,
    });
    await selected(http.get(trash)).expect(200, { items: [deleted.body] });
    await selected(http.get(`${trash}?limit=1&offset=1`)).expect(200, {
      items: [],
    });
    await selected(http.get(`${trash}?limit=0`)).expect(400);
    await selected(http.get(`${trash}/01`)).expect(400);
    await selected(http.get(trash), admin, f.a.id, f.a.otherLocation).expect(
      200,
      { items: [] },
    );
    await selected(
      http.get(trashedPart),
      admin,
      f.a.id,
      f.a.otherLocation,
    ).expect(404);
    await selected(http.get(trashedPart), foreign, f.b.id, f.b.location).expect(
      404,
    );
    await selected(http.post(restore)).send({ version: "3" }).expect(403);
    await selected(http.post(restoreOperation))
      .send({ version: "4" })
      .expect(403);
    await grant("trash.restore");
    await selected(http.post(restore), admin, f.a.id, f.a.otherLocation)
      .send({ version: "3" })
      .expect(404);
    await selected(http.post(restore), foreign, f.b.id, f.b.location)
      .send({ version: "3" })
      .expect(404);
    await selected(http.post(restore)).send({ version: 3 }).expect(400);
    await selected(http.post(restore)).send({ version: "2" }).expect(409);
    await selected(http.get(trashedPart)).expect(200, deleted.body);
    await owner.query(`
      CREATE FUNCTION reject_part_restore_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'test restore audit failure'; END $$;
      CREATE TRIGGER reject_part_restore_audit BEFORE INSERT ON audit_event
      FOR EACH ROW WHEN (NEW.subject_type = 'operation_part' AND NEW.action = 'restore')
      EXECUTE FUNCTION reject_part_restore_audit();
    `);
    try {
      await selected(http.post(restore)).send({ version: "3" }).expect(500);
      await selected(http.get(trashedPart)).expect(200, deleted.body);
    } finally {
      await owner.query(`
        DROP TRIGGER reject_part_restore_audit ON audit_event;
        DROP FUNCTION reject_part_restore_audit();
      `);
    }
    const restored = await Promise.all(
      [1, 2].map(() => selected(http.post(restore)).send({ version: "3" })),
    );
    expect(restored.map(({ status }) => status).sort()).toEqual([200, 409]);
    const success = restored.find(({ status }) => status === 200)!;
    expect(success.body).toEqual({
      ...editedPart.body,
      version: "4",
      updatedAt: expect.stringMatching(/Z$/),
      updatedBy: f.a.readerActor,
    });
    await selected(http.get(parts)).expect(200, { items: [success.body] });
    await selected(http.get(trash)).expect(200, { items: [] });
    await selected(http.get(trashedPart)).expect(404);
    const restores = await owner.query(
      `SELECT before_data, after_data, created_by, visit_id, location_id, request_id
       FROM audit_event WHERE subject_type='operation_part' AND subject_id=$1 AND action='restore'`,
      [part.body.id],
    );
    expect(restores).toHaveLength(1);
    expect(restores[0]).toMatchObject({
      created_by: f.a.readerActor,
      visit_id: freeVisit,
      location_id: f.a.location,
      request_id: success.headers["x-request-id"],
      before_data: { deleted_at: expect.any(String) },
      after_data: { deleted_at: null, deleted_by: null },
    });
    await selected(http.get(trashedOperation)).expect(404);
    await selected(http.post(voidOperation), admin, f.a.id, f.a.otherLocation)
      .send({ version: "3" })
      .expect(403);
    await selected(http.post(voidOperation), foreign, f.b.id, f.b.location)
      .send({ version: "3" })
      .expect(404);
    await selected(http.post(voidOperation)).send({ version: 3 }).expect(400);
    await selected(http.post(voidOperation)).send({ version: "2" }).expect(409);
    const voided = await selected(http.post(voidOperation))
      .send({ version: "3" })
      .expect(200, { id: operationId, version: "4" });
    await selected(http.get(detail)).expect(404);
    await selected(http.get(parts)).expect(404);
    await selected(http.get(operations)).expect(200, { items: [] });
    const deletedOperation = await selected(http.get(trashedOperation)).expect(
      200,
    );
    expect(deletedOperation.body).toMatchObject({
      id: operationId,
      visitId: freeVisit,
      locationId: f.a.location,
      version: "4",
      deletedBy: f.a.readerActor,
      deletedAt: expect.stringMatching(/Z$/),
    });
    await selected(http.get(`${operationTrash}?limit=1`)).expect(200, {
      items: [deletedOperation.body],
    });
    await selected(http.get(`${operationTrash}?limit=0`)).expect(400);
    await selected(http.get(`${operationTrash}/01`)).expect(400);
    await selected(
      http.get(operationTrash),
      admin,
      f.a.id,
      f.a.otherLocation,
    ).expect(200, { items: [] });
    await selected(
      http.get(trashedOperation),
      foreign,
      f.b.id,
      f.b.location,
    ).expect(404);
    await selected(http.post(restoreOperation), foreign, f.b.id, f.b.location)
      .send({ version: "4" })
      .expect(404);
    await selected(
      http.post(restoreOperation),
      admin,
      f.a.id,
      f.a.otherLocation,
    )
      .send({ version: "4" })
      .expect(404);
    await selected(http.post(restoreOperation))
      .send({ version: 4 })
      .expect(400);
    await selected(http.post(restoreOperation))
      .send({ version: "3" })
      .expect(409);
    await selected(http.get(trashedOperation)).expect(
      200,
      deletedOperation.body,
    );

    const operationRace = await Promise.all(
      [1, 2].map(() =>
        selected(http.post(restoreOperation)).send({ version: "4" }),
      ),
    );
    expect(operationRace.map(({ status }) => status).sort()).toEqual([
      200, 409,
    ]);
    const operationRestored = operationRace.find(
      ({ status }) => status === 200,
    )!;
    expect(operationRestored.body).toEqual({ id: operationId, version: "5" });
    const activeOperation = await selected(http.get(detail)).expect(200);
    expect(activeOperation.body.operation).toMatchObject({
      title: winner.body.operation.title,
      note: winner.body.operation.note,
      version: "5",
      deletedAt: null,
      deletedBy: null,
    });
    await selected(http.get(trashedOperation)).expect(404);
    await selected(http.get(parts)).expect(200, { items: [success.body] });
    const operationEvents = await owner.query(
      `SELECT action, before_data, after_data, created_by, visit_id, location_id, request_id FROM audit_event
       WHERE subject_type='service_operation' AND subject_id=$1 AND action IN ('delete','restore') ORDER BY id`,
      [operationId],
    );
    expect(operationEvents).toHaveLength(2);
    expect(operationEvents[0]).toMatchObject({
      action: "delete",
      visit_id: freeVisit,
      location_id: f.a.location,
      created_by: f.a.readerActor,
      request_id: voided.headers["x-request-id"],
      before_data: { deleted_at: null },
      after_data: { deleted_at: expect.any(String) },
    });
    expect(operationEvents[1]).toMatchObject({
      action: "restore",
      visit_id: freeVisit,
      location_id: f.a.location,
      created_by: f.a.readerActor,
      request_id: operationRestored.headers["x-request-id"],
      before_data: { deleted_at: expect.any(String) },
      after_data: { deleted_at: null, deleted_by: null },
    });
    const lifecycle = [
      [part, "operation.part.add", "operation_part", part.body.createdAt],
      [
        editedPart,
        "operation.part.edit",
        "operation_part",
        editedPart.body.updatedAt,
      ],
      [voidedPart, "delete", "operation_part", deleted.body.deletedAt],
      [success, "restore", "operation_part", success.body.updatedAt],
      [voided, "delete", "service_operation", deletedOperation.body.deletedAt],
      [
        operationRestored,
        "restore",
        "service_operation",
        activeOperation.body.operation.updatedAt,
      ],
    ] as const;
    const history = await selected(
      http.get(`${base}/timeline`),
      admin,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    for (const [response, action, subjectType, createdAt] of lifecycle) {
      const requestId = response.headers["x-request-id"];
      expect(
        history.body.items.filter(
          (group: { requestId: string }) => group.requestId === requestId,
        ),
      ).toEqual([
        {
          requestId,
          createdAt,
          actorName: "Reader",
          eventCount: 1,
          eventTypes: [{ action, subjectType }],
        },
      ]);
    }
    await selected(http.post(`${partPath}/void`))
      .send({ version: "4" })
      .expect(200);
    await selected(http.post(voidOperation)).send({ version: "5" }).expect(200);
    await owner.query(
      "UPDATE service_visit SET status='canceled', cancellation_reason='test', updated_at=now(), updated_by=$1 WHERE id=$2",
      [f.system, freeVisit],
    );
    await selected(http.post(operations)).send(createBody).expect(409);
    await selected(http.patch(detail))
      .send({ ...edit, version: "3" })
      .expect(409);
    await selected(http.post(parts)).send(partBody).expect(409);
    await selected(http.post(voidOperation)).send({ version: "6" }).expect(409);
    await selected(http.post(restoreOperation))
      .send({ version: "6" })
      .expect(409);
    expect(
      (await selected(http.get(trashedOperation)).expect(200)).body.version,
    ).toBe("6");
    await selected(http.post(restore)).send({ version: "5" }).expect(409);
    const stillDeleted = await selected(http.get(trashedPart)).expect(200);
    expect(stillDeleted.body.version).toBe("5");
    await selected(http.get(detail)).expect(404);
    const { body: spec } = await http.get("/api/v1/openapi.json").expect(200);
    expect(spec.paths[trash].get.responses["200"].content).toBeDefined();
    expect(spec.paths[`${trash}/{partId}`].get.responses["404"]).toBeDefined();
    expect(
      spec.paths[`${trash}/{partId}/restore`].post.responses["409"],
    ).toBeDefined();
    expect(
      spec.paths[`${operationTrash}/{id}/restore`].post.responses["409"],
    ).toBeDefined();
    expect(
      spec.paths["/api/v1/visits/{visitId}/operations/{operationId}/void"].post
        .responses["200"],
    ).toBeDefined();
    const template = await tx("template.create", (manager) =>
      createTemplate(manager, f.a.id, f.a.location, "GE309", draft),
    );
    await tx("template.publish", (manager) =>
      transitionRevision(
        manager,
        f.a.id,
        f.a.location,
        template.revision.id,
        template.revision.version,
        "publish",
      ),
    );
    await grant("checklist.apply");
    const maintenance = await selected(
      http.post(`/api/v1/visits/${visit}/operations`),
    )
      .send({ revisionId: template.revision.id })
      .expect(201);
    const item = maintenance.body.items[0];
    const itemPath = `/api/v1/visits/${visit}/operations/${maintenance.body.operation.id}/items/${item.id}`;
    const markDone = {
      status: "done",
      operationVersion: maintenance.body.operation.version,
      version: item.version,
    };
    await selected(http.patch(itemPath)).send(markDone).expect(403);
    await selected(http.patch(itemPath), admin, f.a.id, f.a.otherLocation)
      .send(markDone)
      .expect(403);
    const done = await selected(http.patch(itemPath), admin)
      .send(markDone)
      .expect(200);
    await grant("checklist.update");
    const stale = await selected(http.patch(itemPath))
      .send(markDone)
      .expect(409);
    const notApplicable = await selected(http.patch(itemPath))
      .send({
        operationVersion: done.body.operation.version,
        version: done.body.items[0].version,
        status: "not_applicable",
        notApplicableReason: "Private reason",
      })
      .expect(200);
    const checklistTimeline = `/api/v1/visits/${visit}/timeline`;
    await selected(
      http.get(`${checklistTimeline}/${stale.headers["x-request-id"]}`),
      admin,
    ).expect(404);
    for (const [response, actorName, before, after] of [
      [done, "A", "pending", "done"],
      [notApplicable, "Reader", "done", "not_applicable"],
    ] as const) {
      const { body: group } = await selected(
        http.get(`${checklistTimeline}/${response.headers["x-request-id"]}`),
        admin,
      ).expect(200);
      expect(group.actorName).toBe(actorName);
      expect(group.createdAt).toBe(response.body.items[0].updatedAt);
      expect(group.events).toHaveLength(2);
      expect(group.events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "checklist.update",
            subjectType: "operation_checklist_item",
            before: { status: before },
            after: { status: after },
          }),
          expect.objectContaining({
            action: "checklist.update",
            subjectType: "service_operation",
          }),
        ]),
      );
    }
  });

  it("preserves maintenance checklist snapshots across void and restore", async () => {
    const template = await tx("template.create", (m) =>
      createTemplate(m, f.a.id, f.a.location, "RESTORE", draft),
    );
    await tx("template.publish", (m) =>
      transitionRevision(
        m,
        f.a.id,
        f.a.location,
        template.revision.id,
        template.revision.version,
        "publish",
      ),
    );
    const created = await tx("operation.create", (m) =>
      repo(m).create(visit, template.revision.id, {}),
    );
    const id = created.operation.id as string;
    await expect(
      tx("operation.void_open", (m) => repo(m).voidOperation(visit, id, "1")),
    ).resolves.toEqual({ id, version: "2" });
    await expect(
      tx("read", (m) => repo(m).detail(visit, id), false),
    ).rejects.toMatchObject({ kind: "not_found" });
    await expect(
      tx("operation.restore", (m) => repo(m).restoreOperation(id, "2")),
    ).resolves.toEqual({ id, version: "3" });
    const restored = await tx("read", (m) => repo(m).detail(visit, id), false);
    expect(restored.items).toEqual(created.items);
    expect(restored.operation.templateRevisionId).toBe(template.revision.id);
  });
  it("leaves a voided free operation without a note or image in the trash", async () => {
    const [operation] = await tx("fixture", (m) =>
      m.query(
        `INSERT INTO service_operation
         (tenant_id,visit_id,kind,title,created_at,created_by)
         VALUES ($1,$2,'free','Image no longer available',current_setting('app.event_time')::timestamptz,$3)
         RETURNING id`,
        [f.a.id, freeVisit, f.a.actor],
      ),
    );
    const id = operation.id as string;
    await tx("operation.void_open", (m) =>
      repo(m).voidOperation(freeVisit, id, "1"),
    );
    const before = await tx("read", (m) => repo(m).voidedOperation(id), false);
    await expect(
      tx("operation.restore", (m) => repo(m).restoreOperation(id, "2")),
    ).rejects.toMatchObject({ kind: "conflict" });
    await expect(
      tx("read", (m) => repo(m).voidedOperation(id), false),
    ).resolves.toEqual(before);
  });
  it("rejects draft selection and atomically snapshots published labels, versions and audit", async () => {
    const template = await tx("template.create", (m) =>
      createTemplate(m, f.a.id, f.a.location, "OPER", draft),
    );
    await expect(
      tx("operation.create", (m) =>
        repo(m).create(visit, template.revision.id, {}),
      ),
    ).rejects.toThrow();
    expect(
      await f.owner.query(
        "SELECT id FROM service_operation WHERE visit_id=$1",
        [visit],
      ),
    ).toHaveLength(0);
    await tx("template.publish", (m) =>
      transitionRevision(
        m,
        f.a.id,
        f.a.location,
        template.revision.id,
        template.revision.version,
        "publish",
      ),
    );
    const created = await tx("operation.create", (m) =>
      repo(m).create(visit, template.revision.id, { note: "  note  " }),
    );
    expect(
      created.items.map((i) => [
        i.sortOrder,
        i.labelTrSnapshot,
        i.labelEnSnapshot,
        i.labelEsSnapshot,
      ]),
    ).toEqual([
      [0, "Fren", "Brake", "Freno"],
      [1, "Yağ", "Oil", "Aceite"],
    ]);
    expect(created.operation.createdBy).toBe(f.a.actor);
    expect(created.items[0].createdAt).toEqual(created.operation.createdAt);
    const next = await tx("template.revision.create", (m) =>
      createRevision(
        m,
        f.a.id,
        f.a.location,
        template.template.id,
        template.template.version,
        draft,
      ),
    );
    await tx("template.revision.edit", (m) =>
      editRevision(m, f.a.id, f.a.location, next.id, next.version, {
        ...draft,
        items: [{ tr: "Yeni", en: "New", es: "Nuevo" }],
      }),
    );
    const snapshot = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(snapshot.items[0].labelEnSnapshot).toBe("Brake");
    const audit = await f.owner.query(
      "SELECT subject_type FROM audit_event WHERE action='operation.create' AND subject_id=ANY($1::bigint[])",
      [[created.operation.id, ...created.items.map((i) => i.id)]],
    );
    expect(
      audit.filter(
        (a: { subject_type: string }) =>
          a.subject_type === "operation_checklist_item",
      ),
    ).toHaveLength(2);
    const updated = await tx("checklist.update", (m) =>
      repo(m).updateItem(
        visit,
        created.operation.id,
        created.operation.version,
        created.items[0].id,
        created.items[0].version,
        { status: "done" },
      ),
    );
    expect(updated.items[0].updatedBy).toBe(f.a.actor);
    expect(updated.items[0].updatedAt).toMatch(/\.\d{6}Z$/);
    await expect(
      tx("checklist.update", (m) =>
        repo(m).updateItem(
          visit,
          created.operation.id,
          updated.operation.version,
          created.items[0].id,
          created.items[0].version,
          { status: "pending" },
        ),
      ),
    ).rejects.toThrow("conflict");
    await expect(
      tx("checklist.update", (m) =>
        repo(m).updateItem(
          visit,
          created.operation.id,
          created.operation.version,
          created.items[0].id,
          created.items[0].version,
          { status: "pending" },
        ),
      ),
    ).rejects.toThrow("conflict");
    await expect(
      tx("checklist.update", (m) =>
        repo(m).updateItem(
          visit,
          created.operation.id,
          updated.operation.version,
          created.items[0].id,
          updated.items[0].version,
          { status: "not_applicable" },
        ),
      ),
    ).rejects.toThrow();
    const unchanged = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(unchanged.items[0].status).toBe("done");
    expect(unchanged.operation.version).toBe(updated.operation.version);
    await expect(
      tx("operation.update_open", (m) =>
        repo(m).update(visit, created.operation.id, updated.operation.version, {
          title: "Incompatible with maintenance",
          note: "Rejected",
        }),
      ),
    ).rejects.toThrow(OperationInvalid);
    await expect(
      tx(
        "operation.update_open",
        (m) =>
          repo(m).update(
            visit,
            created.operation.id,
            updated.operation.version,
            { note: "denied" },
          ),
        true,
        f.a.readerActor,
      ),
    ).rejects.toThrow();
    await expect(
      tx("operation.create", async (m) => {
        await repo(m).create(visit, template.revision.id, {});
        throw new Error("rollback probe");
      }),
    ).rejects.toThrow("rollback probe");
    expect(
      await f.owner.query(
        "SELECT id FROM service_operation WHERE visit_id=$1",
        [visit],
      ),
    ).toHaveLength(1);
    const crossLocation = await tx(
      "read",
      (m) => repo(m, f.a.otherLocation).detail(visit, created.operation.id),
      false,
    );
    expect(crossLocation.operation.id).toBe(created.operation.id);
    expect(
      await tx(
        "operation.update_open",
        (m) => permissionAllowed(m, "operation.update_open", f.a.otherLocation),
        true,
        f.a.actor,
        f.a.otherLocation,
      ),
    ).toBe(true);
    await expect(
      tx(
        "operation.update_open",
        (m) =>
          repo(m, f.a.otherLocation).update(
            visit,
            created.operation.id,
            updated.operation.version,
            {},
          ),
        true,
        f.a.actor,
        f.a.otherLocation,
      ),
    ).rejects.toThrow("forbidden");
    const afterWrongLocation = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(afterWrongLocation.operation.version).toBe(
      updated.operation.version,
    );
    const race = await Promise.allSettled(
      ["first", "second"].map((note) =>
        tx("operation.update_open", (m) =>
          repo(m).update(
            visit,
            created.operation.id,
            updated.operation.version,
            { note },
          ),
        ),
      ),
    );
    expect(race.filter((result) => result.status === "fulfilled")).toHaveLength(
      1,
    );
    const rejected = race.filter((result) => result.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      kind: "conflict",
    });
    const afterRace = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(afterRace.operation.version).toBe(
      (BigInt(updated.operation.version) + 1n).toString(),
    );
    expect(["first", "second"]).toContain(afterRace.operation.note);
    await f.owner.startTransaction();
    let freeId: string;
    try {
      await f.owner.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      const [free] = await f.owner.query(
        "INSERT INTO service_operation(tenant_id,visit_id,kind,title,created_at,created_by) VALUES($1,$2,'free','Existing',now(),$3) RETURNING id",
        [f.a.id, visit, f.a.actor],
      );
      freeId = free.id;
      await f.owner.commitTransaction();
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
    await expect(
      tx("operation.update_open", (m) =>
        repo(m).update(visit, freeId, "1", { note: "Missing title" }),
      ),
    ).rejects.toThrow(OperationInvalid);
    const completed = await tx("operation.update_open", (m) =>
      repo(m).update(visit, freeId, "1", {
        title: "Existing",
        note: "Recorded the missing note",
      }),
    );
    expect(completed.operation.note).toBe("Recorded the missing note");
    await f.owner.startTransaction();
    try {
      await f.owner.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      await f.owner.query(
        "UPDATE service_visit SET status='canceled', cancellation_reason='test', updated_at=now(), updated_by=$1 WHERE id=$2",
        [f.a.actor, visit],
      );
      await f.owner.commitTransaction();
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
    await expect(
      tx("operation.update_open", (m) =>
        repo(m).update(
          visit,
          created.operation.id,
          afterRace.operation.version,
          {},
        ),
      ),
    ).rejects.toThrow("conflict");
    const afterClosed = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(afterClosed.operation.version).toBe(afterRace.operation.version);
  });
});
