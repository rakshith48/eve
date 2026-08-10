import type { DataContent } from "ai";
import { z } from "#compiled/zod/index.js";

import type { SessionCommand, SessionTimeoutHookPayload } from "#channel/types.js";
import {
  SESSION_INBOX_WIRE_VERSION,
  SessionInboxWireError,
} from "#execution/wire/session-inbox-contract.js";
import { inputResponseSchema } from "#runtime/input/types.js";
import { jsonObjectSchema } from "#shared/json-schemas.js";
import { formatValidationError } from "#runtime/validation.js";

const providerOptionsSchema = z.record(z.string(), jsonObjectSchema);
const textPartSchema = z
  .object({
    providerOptions: providerOptionsSchema.optional(),
    text: z.string(),
    type: z.literal("text"),
  })
  .strict();

const binaryDataSchema = z.custom<DataContent | URL>(
  (value) =>
    typeof value === "string" ||
    value instanceof Uint8Array ||
    value instanceof ArrayBuffer ||
    value instanceof URL,
  "Expected a string, URL, Uint8Array, or ArrayBuffer.",
);
const imagePartSchema = z
  .object({
    image: binaryDataSchema,
    mediaType: z.string().optional(),
    providerOptions: providerOptionsSchema.optional(),
    type: z.literal("image"),
  })
  .strict();
const filePartSchema = z
  .object({
    data: binaryDataSchema,
    filename: z.string().optional(),
    mediaType: z.string(),
    providerOptions: providerOptionsSchema.optional(),
    type: z.literal("file"),
  })
  .strict();
const userContentSchema = z.union([
  z.string(),
  z.array(z.discriminatedUnion("type", [textPartSchema, imagePartSchema, filePartSchema])),
]);

/**
 * The complete eve-owned payload contract. Adapter fields are the explicit
 * extension point and pass through unchanged; changing any declared field is
 * a session-inbox wire-version change.
 */
const deliverPayloadSchema = z
  .object({
    context: z.array(z.string()).optional(),
    inputResponses: z.array(inputResponseSchema).optional(),
    message: userContentSchema.optional(),
    outputSchema: jsonObjectSchema.optional(),
  })
  .loose();

const authSchema = z
  .object({
    attributes: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
    authenticator: z.string(),
    issuer: z.string().optional(),
    principalId: z.string(),
    principalType: z.string(),
    subject: z.string().optional(),
  })
  .strict();
const callerSchema = z
  .object({
    callId: z.string(),
    replyTo: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("hook"), token: z.string() }).strict(),
      z.object({ kind: z.literal("callback"), url: z.string() }).strict(),
    ]),
    subagentName: z.string(),
  })
  .strict();
const version = z.literal(SESSION_INBOX_WIRE_VERSION);

/** The one complete schema for persisted session-inbox wire version 1. */
export const sessionInboxV1Schema = z.discriminatedUnion("kind", [
  z
    .object({
      auth: authSchema.nullable().optional(),
      caller: callerSchema.optional(),
      kind: z.literal("deliver"),
      payload: deliverPayloadSchema.optional(),
      payloads: z.array(deliverPayloadSchema),
      requestId: z.string().optional(),
      version,
    })
    .strict(),
  z.object({ kind: z.literal("session-timeout"), version }).strict(),
  z.object({ kind: z.literal("clear"), version }).strict(),
  z.object({ kind: z.literal("compact"), version }).strict(),
  z.object({ kind: z.literal("reset"), reason: z.string().optional(), version }).strict(),
  z.object({ kind: z.literal("cancel"), turnId: z.string().optional(), version }).strict(),
]);

export type SessionInboxWire = z.infer<typeof sessionInboxV1Schema>;

/** Builds and validates the complete current wire value before persistence. */
export function encodeSessionCommand(
  command: SessionCommand | SessionTimeoutHookPayload,
): SessionInboxWire {
  const wire =
    command.kind === "send"
      ? {
          auth: command.auth,
          caller: command.caller,
          kind: "deliver" as const,
          payload: command.payload,
          payloads: [command.payload],
          requestId: command.requestId,
          version: SESSION_INBOX_WIRE_VERSION,
        }
      : { ...command, version: SESSION_INBOX_WIRE_VERSION };
  const parsed = sessionInboxV1Schema.safeParse(wire);
  if (!parsed.success) {
    throw new SessionInboxWireError(
      `Produced a session inbox payload that does not match wire version ${SESSION_INBOX_WIRE_VERSION}: ${formatValidationError(parsed.error)}`,
    );
  }
  return parsed.data;
}
