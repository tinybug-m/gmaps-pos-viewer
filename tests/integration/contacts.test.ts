import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Viewer } from "@/lib/permissions";
import { getLeadActivity } from "@/server/dal/activity";
import { assignLeads } from "@/server/dal/assignments";
import { addContactEmail } from "@/server/dal/contacts";
import { auditLog, leadContactEmails } from "@/server/db/schema";
import { createTestDb, describeDb, type TestDb } from "../support/db";
import { insertLead, insertUser } from "../support/factories";

describeDb("saving email addresses on a lead", () => {
  let t: TestDb;
  let admin: Viewer;
  let supervisor: Viewer;
  let alice: Viewer;
  let bob: Viewer;

  beforeAll(async () => {
    t = await createTestDb();
    const as = async (role: Viewer["role"]) => ({ id: (await insertUser(t.db, role)).id, role });
    admin = await as("admin");
    supervisor = await as("supervisor");
    alice = await as("caller");
    bob = await as("caller");
  });
  afterAll(async () => {
    await t?.drop();
  });

  async function leadFor(owner: Viewer = alice) {
    const lead = await insertLead(t.db);
    await assignLeads(t.db, admin, { leadIds: [lead.id], toUserId: owner.id, expected: { [lead.id]: null } });
    return lead;
  }

  it("saves a found address for the lead, once, and shows it in the lead's activity", async () => {
    const lead = await leadFor();
    expect(await addContactEmail(t.db, alice, { leadId: lead.id, address: " Owner@Prospect.example.com " })).toEqual({
      ok: true,
      address: "owner@prospect.example.com",
      added: true,
    });
    expect(await addContactEmail(t.db, alice, { leadId: lead.id, address: "owner@prospect.example.com" })).toMatchObject({ ok: true, added: false });

    const rows = await t.db.select().from(leadContactEmails).where(eq(leadContactEmails.leadId, lead.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ address: "owner@prospect.example.com", addedBy: alice.id });
    const audits = await t.db.select().from(auditLog).where(eq(auditLog.entityId, lead.id));
    expect(audits.filter((a) => a.action === "lead.contact_email_added")).toHaveLength(1);

    const activity = await getLeadActivity(t.db, supervisor, lead.id);
    expect(activity!.contactEmails).toMatchObject([{ address: "owner@prospect.example.com", by: { id: alice.id } }]);
  });

  it("only lets the lead's owner or an admin add one, and checks the address", async () => {
    const lead = await leadFor();
    expect(await addContactEmail(t.db, bob, { leadId: lead.id, address: "x@prospect.example.com" })).toMatchObject({ ok: false, code: "not_found" });
    expect(await addContactEmail(t.db, supervisor, { leadId: lead.id, address: "x@prospect.example.com" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await addContactEmail(t.db, alice, { leadId: lead.id, address: "not an email" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await addContactEmail(t.db, admin, { leadId: lead.id, address: "x@prospect.example.com" })).toMatchObject({ ok: true, added: true });
  });
});
