import "server-only";
import { and, eq } from "drizzle-orm";
import type { Viewer } from "@/lib/permissions";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { leadContactEmails } from "../db/schema";
import { fail, type Result } from "../result";
import { addContactEmailInput, firstIssue } from "../validation";
import { isFailure, lockLead } from "./activity";
import { writeAudit } from "./audit";

export type AddContactEmailResult = Result<{ address: string; added: boolean }>;

/**
 * Save an email address for a lead, found by the caller. Adding one that's
 * already saved is not an error (`added: false`), so a double click is harmless.
 */
export async function addContactEmail(db: Db, actor: Viewer, input: unknown, ctx: { ip?: string | null; now?: Date } = {}): Promise<AddContactEmailResult> {
  const parsed = addContactEmailInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, address } = parsed.data;
  const now = ctx.now ?? new Date();

  try {
    return await db.transaction(async (tx): Promise<AddContactEmailResult> => {
      const lead = await lockLead(tx, actor, leadId, "lead.addContact");
      if (isFailure(lead)) return lead;

      const [existing] = await tx
        .select({ id: leadContactEmails.id })
        .from(leadContactEmails)
        .where(and(eq(leadContactEmails.leadId, leadId), eq(leadContactEmails.address, address)));
      if (existing) return { ok: true, address, added: false };

      const [row] = await tx
        .insert(leadContactEmails)
        .values({ leadId, address, addedBy: actor.id, createdAt: now })
        .returning({ id: leadContactEmails.id });
      await writeAudit(tx, {
        actorId: actor.id,
        action: "lead.contact_email_added",
        entityType: "lead",
        entityId: leadId,
        after: { contactEmailId: row.id },
        ip: ctx.ip,
      });
      return { ok: true, address, added: true };
    });
  } catch (err) {
    // A parallel request saved the same address first.
    if (isUniqueViolation(err, "lead_contact_emails_lead_address_unique")) return { ok: true, address, added: false };
    throw err;
  }
}
