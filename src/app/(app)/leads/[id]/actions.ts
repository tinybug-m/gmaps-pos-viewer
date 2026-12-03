"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { clientIp } from "@/server/auth/login";
import { requireViewer } from "@/server/auth/session";
import {
  addNote,
  cancelFollowUp,
  changeStatus,
  logCall,
  setFollowUp,
  voidEntry,
  type LogCallResult,
  type StatusResult,
} from "@/server/dal/activity";
import { correctCall, skipLead, undoCall, undoSkip, type CorrectResult, type SkipResult, type UndoResult } from "@/server/dal/corrections";
import { addContactEmail, type AddContactEmailResult } from "@/server/dal/contacts";
import { sendLeadEmail, type SendEmailResult } from "@/server/dal/emails";
import { getDb } from "@/server/db/client";
import { emailConfig } from "@/server/email/config";
import { createMailer } from "@/server/email/mailer";
import type { Result } from "@/server/result";

// Each action is a public endpoint: the DAL validates the input, locks the
// lead and re-checks the viewer's rights on every call.

async function context() {
  return { viewer: await requireViewer(), ctx: { ip: clientIp(await headers()) } };
}

function done<R extends { ok: boolean }>(result: R): R {
  if (result.ok) refresh();
  return result;
}

export async function logCallAction(input: unknown): Promise<LogCallResult> {
  const { viewer, ctx } = await context();
  return done(await logCall(getDb(), viewer, input, ctx));
}

export async function changeStatusAction(input: unknown): Promise<StatusResult> {
  const { viewer, ctx } = await context();
  return done(await changeStatus(getDb(), viewer, input, ctx));
}

export async function addNoteAction(input: unknown): Promise<Result<{ noteId: string }>> {
  const { viewer, ctx } = await context();
  return done(await addNote(getDb(), viewer, input, ctx));
}

export async function setFollowUpAction(input: unknown): Promise<Result<{ followUpId: string }>> {
  const { viewer, ctx } = await context();
  return done(await setFollowUp(getDb(), viewer, input, ctx));
}

export async function cancelFollowUpAction(input: unknown): Promise<Result> {
  const { viewer, ctx } = await context();
  return done(await cancelFollowUp(getDb(), viewer, input, ctx));
}

export async function voidEntryAction(input: unknown): Promise<Result> {
  const { viewer, ctx } = await context();
  return done(await voidEntry(getDb(), viewer, input, ctx));
}

export async function undoCallAction(input: unknown): Promise<UndoResult> {
  const { viewer, ctx } = await context();
  return done(await undoCall(getDb(), viewer, input, ctx));
}

export async function correctCallAction(input: unknown): Promise<CorrectResult> {
  const { viewer, ctx } = await context();
  return done(await correctCall(getDb(), viewer, input, ctx));
}

export async function skipLeadAction(input: unknown): Promise<SkipResult> {
  const { viewer, ctx } = await context();
  return done(await skipLead(getDb(), viewer, input, ctx));
}

export async function undoSkipAction(input: unknown): Promise<UndoResult> {
  const { viewer, ctx } = await context();
  return done(await undoSkip(getDb(), viewer, input, ctx));
}

export async function sendLeadEmailAction(input: unknown): Promise<SendEmailResult> {
  const { viewer, ctx } = await context();
  const config = emailConfig();
  return done(await sendLeadEmail(getDb(), viewer, input, { config, mailer: createMailer(config), ip: ctx.ip }));
}

export async function addContactEmailAction(input: unknown): Promise<AddContactEmailResult> {
  const { viewer, ctx } = await context();
  return done(await addContactEmail(getDb(), viewer, input, ctx));
}
