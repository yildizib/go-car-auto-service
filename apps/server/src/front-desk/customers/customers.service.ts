import { Injectable } from '@nestjs/common';
import { and, desc, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm';
import type {
  Contact,
  CreateCustomerRequest,
  CreateCustomerResponse,
  CustomerSearchResult,
  CustomerView,
  UpdateCustomerRequest,
} from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { canonicalPhone, foldSearch } from '../../common/normalize.js';
import {
  customer,
  customerContact,
  serviceVisit,
  vehicle,
  vehicleCustomer,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, likeContains, notFound, SEARCH_LIMIT, versionConflict } from '../common.js';

/** Search text covers the display name and every contact name and e-mail. */
function searchText(displayName: string, contacts: readonly Contact[]): string {
  return foldSearch([displayName, ...contacts.flatMap((c) => [c.name, c.email ?? ''])].join(' '));
}

const phoneNeedle = canonicalPhone;

function contactRows(tenantId: string, customerId: string, contacts: readonly Contact[]) {
  return contacts.map((c) => ({
    tenantId,
    customerId,
    name: c.name,
    phone: c.phone ?? null,
    phoneDigits: c.phone ? canonicalPhone(c.phone) : null,
    email: c.email ?? null,
    isPrimary: c.isPrimary,
  }));
}

@Injectable()
export class CustomersService {
  async search(tx: Tx, actor: Actor, q: string | undefined): Promise<CustomerSearchResult[]> {
    const folded = foldSearch(q ?? '');
    const needle = phoneNeedle(q ?? '');
    const rows = await tx
      .select()
      .from(customer)
      .where(
        and(
          eq(customer.tenantId, actor.tenantId),
          folded === ''
            ? undefined
            : or(
                sql`${customer.searchText} like ${likeContains(folded)}`,
                needle.length >= 3
                  ? exists(
                      tx
                        .select({ one: sql`1` })
                        .from(customerContact)
                        .where(
                          and(
                            eq(customerContact.customerId, customer.id),
                            sql`${customerContact.phoneDigits} like ${likeContains(needle)}`,
                          ),
                        ),
                    )
                  : undefined,
              ),
        ),
      )
      .orderBy(desc(customer.createdAt), customer.id)
      .limit(SEARCH_LIMIT);
    return this.toResults(tx, actor, rows);
  }

  private async toResults(
    tx: Tx,
    actor: Actor,
    rows: (typeof customer.$inferSelect)[],
  ): Promise<CustomerSearchResult[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const contacts = await tx
      .select()
      .from(customerContact)
      .where(
        and(eq(customerContact.tenantId, actor.tenantId), inArray(customerContact.customerId, ids)),
      );
    const plates = await tx
      .select({ customerId: vehicleCustomer.customerId, plate: vehicle.plate })
      .from(vehicleCustomer)
      .innerJoin(vehicle, eq(vehicle.id, vehicleCustomer.vehicleId))
      .where(
        and(
          eq(vehicleCustomer.tenantId, actor.tenantId),
          inArray(vehicleCustomer.customerId, ids),
          isNull(vehicleCustomer.validTo),
        ),
      );
    return rows.map((r) => {
      const own = contacts.filter((c) => c.customerId === r.id);
      const primary = own.find((c) => c.isPrimary) ?? own[0];
      return {
        id: r.id,
        kind: r.kind,
        displayName: r.displayName,
        status: r.status,
        primaryPhone: primary?.phone ?? null,
        plates: plates.filter((p) => p.customerId === r.id).map((p) => p.plate),
      };
    });
  }

  async get(tx: Tx, actor: Actor, id: string): Promise<CustomerView> {
    const [row] = await tx
      .select()
      .from(customer)
      .where(and(eq(customer.id, id), eq(customer.tenantId, actor.tenantId)));
    if (!row) throw notFound();
    return this.view(tx, row);
  }

  private async view(tx: Tx, row: typeof customer.$inferSelect): Promise<CustomerView> {
    const contacts = await tx
      .select()
      .from(customerContact)
      .where(
        and(eq(customerContact.tenantId, row.tenantId), eq(customerContact.customerId, row.id)),
      )
      .orderBy(desc(customerContact.isPrimary), customerContact.createdAt, customerContact.id);
    return {
      id: row.id,
      kind: row.kind,
      displayName: row.displayName,
      status: row.status,
      contacts: contacts.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email,
        isPrimary: c.isPrimary,
      })),
      version: row.version,
    };
  }

  async create(tx: Tx, actor: Actor, body: CreateCustomerRequest): Promise<CreateCustomerResponse> {
    const duplicates = await this.findDuplicates(tx, actor, body);
    const [created] = await tx
      .insert(customer)
      .values({
        tenantId: actor.tenantId,
        kind: body.kind,
        displayName: body.displayName,
        searchText: searchText(body.displayName, body.contacts),
      })
      .returning();
    if (body.contacts.length > 0) {
      await tx
        .insert(customerContact)
        .values(contactRows(actor.tenantId, created!.id, body.contacts));
    }
    return { customer: await this.view(tx, created!), duplicates };
  }

  /** Same phone or same folded name. Hints only: the caller still creates the customer. */
  private async findDuplicates(
    tx: Tx,
    actor: Actor,
    body: CreateCustomerRequest,
  ): Promise<CustomerSearchResult[]> {
    const folded = foldSearch(body.displayName);
    const byName = await tx
      .select()
      .from(customer)
      .where(
        and(
          eq(customer.tenantId, actor.tenantId),
          sql`${customer.searchText} like ${likeContains(folded)}`,
        ),
      )
      .limit(SEARCH_LIMIT);
    const exactName = byName.filter((r) => foldSearch(r.displayName) === folded);
    const phones = body.contacts
      .map((c) => phoneNeedle(c.phone ?? ''))
      .filter((p) => p.length >= 7);
    const byPhone = phones.length
      ? await tx
          .select({ id: customerContact.customerId })
          .from(customerContact)
          .where(
            and(
              eq(customerContact.tenantId, actor.tenantId),
              or(...phones.map((p) => sql`${customerContact.phoneDigits} like ${likeContains(p)}`)),
            ),
          )
      : [];
    const phoneIds = [...new Set(byPhone.map((r) => r.id))].filter(
      (id) => !exactName.some((r) => r.id === id),
    );
    const phoneRows = phoneIds.length
      ? await tx
          .select()
          .from(customer)
          .where(and(eq(customer.tenantId, actor.tenantId), inArray(customer.id, phoneIds)))
      : [];
    return this.toResults(tx, actor, [...exactName, ...phoneRows].slice(0, SEARCH_LIMIT));
  }

  async update(
    tx: Tx,
    actor: Actor,
    id: string,
    body: UpdateCustomerRequest,
  ): Promise<CustomerView> {
    const [before] = await tx
      .select()
      .from(customer)
      .where(and(eq(customer.id, id), eq(customer.tenantId, actor.tenantId)));
    if (!before) throw notFound();
    if (before.version !== body.version) throw versionConflict();

    if (body.status === 'inactive' && before.status !== 'inactive') {
      const [open] = await tx
        .select({ id: serviceVisit.id })
        .from(serviceVisit)
        .where(and(eq(serviceVisit.customerId, id), eq(serviceVisit.status, 'open')))
        .limit(1);
      if (open) throw conflict('has_open_visit');
    }

    const contacts =
      body.contacts ??
      (await tx.select().from(customerContact).where(eq(customerContact.customerId, id)));
    if (
      before.kind === 'organization' &&
      !contacts.some((c) => ('isPrimary' in c ? c.isPrimary : false))
    ) {
      throw conflict('primary_contact_required');
    }

    const displayName = body.displayName ?? before.displayName;
    const [after] = await tx
      .update(customer)
      .set({
        displayName,
        status: body.status ?? before.status,
        searchText: searchText(
          displayName,
          contacts.map((c) => ({
            name: c.name,
            email: c.email ?? null,
            phone: c.phone ?? null,
            isPrimary: c.isPrimary,
          })),
        ),
        updatedAt: new Date(),
        version: sql`${customer.version} + 1`,
      })
      .where(
        and(
          eq(customer.id, id),
          eq(customer.tenantId, actor.tenantId),
          eq(customer.version, body.version),
        ),
      )
      .returning();
    if (!after) throw versionConflict();

    if (body.contacts) {
      await tx.delete(customerContact).where(eq(customerContact.customerId, id));
      if (body.contacts.length > 0) {
        await tx.insert(customerContact).values(contactRows(actor.tenantId, id, body.contacts));
      }
    }
    return this.view(tx, after);
  }
}
