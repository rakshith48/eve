import type { VersionMigration } from "#execution/durable-session-migrations/chain.js";
import { isObject } from "#shared/guards.js";

/**
 * Version 0 is the unversioned era. Its sole shape change is the raw `send`
 * command persisted by eve 0.30.3–0.30.8; legacy `deliver` already has the
 * v1 discriminator and needs only the version stamp.
 *
 * This module is removable once runs created by that cohort have aged out
 * under the 30-day default session timeout.
 */
function migrateSessionInboxWireV0(
  prior: unknown,
): Record<string, unknown> & { readonly version: 1 } {
  const value = prior as Record<string, unknown>;
  if (value.kind === "send") return migrateLegacySend(value);

  if (
    value.kind === "deliver" &&
    !(Array.isArray(value.payloads) && value.payloads.every(isObject))
  ) {
    throw new Error("legacy deliver payload has no object-array payloads field.");
  }

  return { ...value, version: 1 };
}

function migrateLegacySend(
  send: Record<string, unknown>,
): Record<string, unknown> & { readonly version: 1 } {
  if (!isObject(send.payload)) {
    throw new Error("legacy send command has no object payload field.");
  }

  return {
    auth: send.auth,
    caller: send.caller,
    kind: "deliver",
    payload: send.payload,
    payloads: [send.payload],
    requestId: send.requestId,
    version: 1,
  };
}

export const sessionInboxWireV0Migration: VersionMigration = {
  from: 0,
  migrate: migrateSessionInboxWireV0,
  to: 1,
};
