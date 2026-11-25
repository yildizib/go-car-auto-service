import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { DataSource, QueryRunner } from "typeorm";

describe("appointment and visit migration on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  const schema = `ge005_${process.pid}_${Date.now()}`;
  const migrate = (action: "run" | "revert") =>
    execFileSync(
      process.execPath,
      [
        "node_modules/typeorm/cli.js",
        `migration:${action}`,
        "-d",
        "test/historical-data-source.cjs",
      ],
      {
        env: {
          ...process.env,
          TEST_MIGRATION_TARGET: "1800000000002",
          DATABASE_URL: process.env.TEST_DATABASE_URL,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
  jest.setTimeout(30000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url)
      throw new Error(
        "TEST_DATABASE_URL is required for migration integration tests",
      );
    db = new DataSource({ type: "postgres", url });
    await db.initialize();
    q = db.createQueryRunner();
    await q.connect();
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    migrate("run");
  });
  afterAll(async () => {
    if (q) {
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("enforces tenant references, conversion, handover and visit states", async () => {
    const actor = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    const tenants = await q.query(
      "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1),('B','active','en',now(),$1) RETURNING id",
      [actor],
    );
    const [a, b] = tenants.map((r: { id: string }) => r.id);
    const locations = await q.query(
      "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$3),($2,'B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    const secondLocation = (
      await q.query(
        "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'A2','active',now(),$2) RETURNING id",
        [a, actor],
      )
    )[0].id;
    const users = await q.query(
      "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('staff','hash',false,'active',now(),$1) RETURNING id",
      [actor],
    );
    const customers = await q.query(
      "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','A','A','1','active',now(),$3),($2,'person','B','B','2','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    await q.startTransaction();
    const vehicles = await q.query(
      "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'A','A','active',now(),$3),($2,'B','B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    await q.query(
      "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$3,$5,now(),now(),$7),($2,$4,$6,now(),now(),$7)",
      [
        a,
        b,
        vehicles[0].id,
        vehicles[1].id,
        customers[0].id,
        customers[1].id,
        actor,
      ],
    );
    await q.commitTransaction();
    const appointment = async (
      tenant: string,
      loc: string,
      customer: string | null,
      vehicle: string | null,
    ) =>
      (
        await q.query(
          "INSERT INTO appointment (tenant_id,location_id,customer_id,vehicle_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Name','123','2026-11-26T11:30:00+03:00','Service','scheduled',now(),$5) RETURNING id",
          [tenant, loc, customer, vehicle, actor],
        )
      )[0].id as string;
    const appt = await appointment(a, locations[0].id, null, null);
    const foreignAppt = await appointment(
      b,
      locations[1].id,
      customers[1].id,
      vehicles[1].id,
    );
    await expect(appointment(a, locations[1].id, null, null)).rejects.toThrow();
    await expect(
      appointment(a, locations[0].id, customers[1].id, null),
    ).rejects.toThrow();
    await expect(
      appointment(a, locations[0].id, null, vehicles[1].id),
    ).rejects.toThrow();
    expect(
      (
        await q.query(
          "SELECT scheduled_at = '2026-11-26T08:30:00Z'::timestamptz AS matches FROM appointment WHERE id=$1",
          [appt],
        )
      )[0].matches,
    ).toBe(true);
    const insertVisit = async (
      tenant: string,
      loc: string,
      cust: string,
      car: string,
      apptId: string | null,
      previous: string | null = null,
      transfer: string | null = null,
    ) =>
      (
        await q.query(
          "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,appointment_id,previous_visit_id,transfer_reason,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'Name','Plate',10,'Issue','open',now(),$8) RETURNING id",
          [tenant, loc, cust, car, apptId, previous, transfer, actor],
        )
      )[0].id as string;
    const intake = async (
      tenant: string,
      loc: string,
      cust: string,
      car: string,
      apptId: string | null,
      previous: string | null = null,
    ) => {
      await q.startTransaction();
      try {
        const id = await insertVisit(
          tenant,
          loc,
          cust,
          car,
          apptId,
          previous,
          previous ? "move" : null,
        );
        await q.query(
          "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Person','1',$3,now(),$4)",
          [tenant, id, users[0].id, actor],
        );
        if (apptId)
          await q.query(
            "UPDATE appointment SET status='converted',updated_at=now(),updated_by=$1 WHERE id=$2",
            [actor, apptId],
          );
        await q.commitTransaction();
        return id;
      } catch (error) {
        await q.rollbackTransaction();
        throw error;
      }
    };
    const visit = await intake(
      a,
      locations[0].id,
      customers[0].id,
      vehicles[0].id,
      appt,
    );
    const foreignVisit = await intake(
      b,
      locations[1].id,
      customers[1].id,
      vehicles[1].id,
      foreignAppt,
    );
    await expect(
      q.query(
        "UPDATE appointment SET status='scheduled',updated_at=now(),updated_by=$1 WHERE id=$2",
        [actor, appt],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE appointment SET deleted_at=now(),deleted_by=$1 WHERE id=$2",
        [actor, appt],
      ),
    ).rejects.toThrow();
    const unconverted = await appointment(a, locations[0].id, null, null);
    await expect(
      q.query(
        "UPDATE appointment SET status='converted',updated_at=now(),updated_by=$1 WHERE id=$2",
        [actor, unconverted],
      ),
    ).rejects.toThrow();
    await expect(
      intake(a, secondLocation, customers[0].id, vehicles[0].id, null, visit),
    ).rejects.toThrow();
    await expect(
      insertVisit(a, locations[0].id, customers[0].id, vehicles[0].id, appt),
    ).rejects.toThrow();
    await expect(
      insertVisit(a, locations[1].id, customers[0].id, vehicles[0].id, null),
    ).rejects.toThrow();
    await expect(
      insertVisit(a, locations[0].id, customers[1].id, vehicles[0].id, null),
    ).rejects.toThrow();
    await expect(
      insertVisit(a, locations[0].id, customers[0].id, vehicles[1].id, null),
    ).rejects.toThrow();
    await expect(
      insertVisit(
        a,
        locations[0].id,
        customers[0].id,
        vehicles[0].id,
        foreignAppt,
      ),
    ).rejects.toThrow();
    await expect(
      insertVisit(
        a,
        locations[0].id,
        customers[0].id,
        vehicles[0].id,
        null,
        foreignVisit,
        "move",
      ),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE service_visit SET location_id=$1 WHERE id=$2", [
        secondLocation,
        visit,
      ]),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE service_visit SET status='closed' WHERE id=$1", [visit]),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE service_visit SET status='closed',closed_at=now(),result_summary='Done' WHERE id=$1",
        [visit],
      ),
    ).rejects.toThrow();
    await expect(
      insertVisit(a, secondLocation, customers[0].id, vehicles[0].id, null),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE service_visit SET status='canceled' WHERE id=$1", [
        visit,
      ]),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE service_visit SET odometer_km=-1 WHERE id=$1", [visit]),
    ).rejects.toThrow();
    for (const field of [
      "complaint",
      "customer_name_snapshot",
      "plate_snapshot",
    ]) {
      await expect(
        q.query(`UPDATE service_visit SET ${field}='  ' WHERE id=$1`, [visit]),
      ).rejects.toThrow();
    }
    await expect(
      q.query(
        "UPDATE service_visit SET odometer_unavailable_reason='unknown' WHERE id=$1",
        [visit],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE service_visit SET odometer_km=NULL,odometer_unavailable_reason='  ' WHERE id=$1",
        [visit],
      ),
    ).rejects.toThrow();
    await q.query(
      "UPDATE service_visit SET odometer_km=NULL,odometer_unavailable_reason='unavailable' WHERE id=$1",
      [visit],
    );
    await q.query(
      "UPDATE service_visit SET odometer_km=0,odometer_unavailable_reason=NULL WHERE id=$1",
      [visit],
    );
    await expect(
      q.query("UPDATE service_visit SET previous_visit_id=$1 WHERE id=$1", [
        visit,
      ]),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Person',$3,now(),$4)",
        [a, visit, users[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Person','1',$3,now(),$4)",
        [a, visit, users[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,staff_user_id,created_at,created_by) VALUES ($1,$2,'pickup','Person',$3,now(),$4)",
        [a, foreignVisit, users[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,staff_user_id,created_at,created_by) VALUES ($1,$2,'pickup','Person',$3,now(),$4)",
        [a, visit, users[0].id, actor],
      ),
    ).rejects.toThrow();
    await q.startTransaction();
    await q.query(
      "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,staff_user_id,created_at,created_by) VALUES ($1,$2,'pickup','Person',$3,now(),$4)",
      [a, visit, users[0].id, actor],
    );
    await q.query(
      "UPDATE service_visit SET status='closed',closed_at=now(),result_summary='Done',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, visit],
    );
    await q.commitTransaction();
    await intake(
      a,
      secondLocation,
      customers[0].id,
      vehicles[0].id,
      null,
      visit,
    );
    await expect(
      intake(a, locations[0].id, customers[0].id, vehicles[0].id, null, visit),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE service_visit SET closed_at=closed_at+interval '1 day' WHERE id=$1",
        [visit],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM service_visit WHERE id=$1", [visit]),
    ).rejects.toThrow();
    await q.query(
      "UPDATE service_visit SET status='canceled',cancellation_reason='reason',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, foreignVisit],
    );
  });
  it("reverts and reapplies this migration", async () => {
    const applied = (
      await q.query("SELECT count(*)::int AS n FROM migrations")
    )[0].n as number;
    for (let i = 0; i < applied; i++) {
      migrate("revert");
      if (
        (await q.query("SELECT to_regclass('service_visit') AS name"))[0]
          .name === null
      )
        break;
    }
    expect(
      (await q.query("SELECT to_regclass('service_visit') AS name"))[0].name,
    ).toBeNull();
    expect(
      (await q.query("SELECT to_regclass('vehicle') AS name"))[0].name,
    ).not.toBeNull();
    migrate("run");
    expect(
      (await q.query("SELECT count(*)::int AS n FROM migrations"))[0].n,
    ).toBe(applied);
  });
});
