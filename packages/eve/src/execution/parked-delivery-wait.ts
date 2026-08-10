import type { DeliverHookPayload, DeliverPayload } from "#channel/types.js";
import type { DurableSessionState } from "#execution/durable-session-store.js";
import { routeDeliverToChildren } from "#execution/route-child-delivery.js";
import type { SessionCommandInbox } from "#execution/session-command-inbox.js";
import { reportDroppedWirePayloadStep } from "#execution/report-dropped-wire-payload-step.js";
import {
  decodeSessionInbox,
  SessionInboxWireError,
  type DecodedSessionInbox,
} from "#execution/wire/session-inbox-wire.js";
import { coalesceDeliveries } from "#harness/messages.js";

type NextSessionAction =
  | { readonly kind: "clear" }
  | { readonly kind: "compact" }
  | { readonly kind: "expired" }
  | { readonly kind: "reset" }
  | AuthorizationCallbackInstruction
  | {
      readonly delivery: DeliverHookPayload | null;
      readonly kind: "delivery";
    };

/** One authorization-callback read surfaced during a parked wait. */
export interface AuthorizationCallbackInstruction {
  readonly kind: "authorization";
  /** True when the authorization hook closed; no further callbacks can arrive. */
  readonly closed: boolean;
  readonly payloads: readonly DeliverPayload[];
}

/** What the parked driver should do with the next session activity. */
export type NextTurnInstruction =
  | { readonly kind: "clear" }
  | { readonly kind: "compact" }
  | { readonly kind: "expired" }
  | { readonly kind: "reset" }
  | { readonly kind: "closed" }
  | { readonly kind: "cancel-turn" }
  | AuthorizationCallbackInstruction
  | {
      readonly kind: "turn";
      readonly deliver: DeliverHookPayload;
      readonly remainder: DeliverPayload;
    };

/**
 * Awaits the next delivery that requires driver action while the session
 * is parked. Deliveries fully routed to a descendant leave the parent with
 * no turn to run, so this keeps waiting until a delivery produces a parent
 * turn, a cancellation, expiry, or hook closure. The wait is unbounded by
 * design: a parked session lives until something addresses it.
 *
 * With `awaitAuthorizationCallbacks`, the inbox's authorization window stays
 * open for the whole wait — including iterations that consume activity
 * without producing a parent turn (no-op cancels, fully-routed descendant
 * deliveries) — so an open challenge's callback surfaces as an
 * `"authorization"` instruction no matter when it arrives.
 */
export async function nextTurnDelivery(input: {
  readonly awaitAuthorizationCallbacks?: boolean;
  readonly bufferedDeliveries: DeliverHookPayload[];
  readonly bufferedSessionControls: Array<"clear" | "compact" | "expired" | "reset">;
  readonly commandInbox: SessionCommandInbox;
  readonly deferDeliveries?: boolean;
  readonly driverWritable: WritableStream<Uint8Array>;
  readonly sessionState: DurableSessionState;
}): Promise<NextTurnInstruction> {
  if (input.awaitAuthorizationCallbacks !== true) {
    return await awaitNextTurnDelivery(input);
  }

  input.commandInbox.setAuthorizationWindow(true);
  try {
    return await awaitNextTurnDelivery(input);
  } finally {
    input.commandInbox.setAuthorizationWindow(false);
  }
}

async function awaitNextTurnDelivery(input: {
  readonly bufferedDeliveries: DeliverHookPayload[];
  readonly bufferedSessionControls: Array<"clear" | "compact" | "expired" | "reset">;
  readonly commandInbox: SessionCommandInbox;
  readonly deferDeliveries?: boolean;
  readonly driverWritable: WritableStream<Uint8Array>;
  readonly sessionState: DurableSessionState;
}): Promise<NextTurnInstruction> {
  while (true) {
    const nextAction = await waitForNextSessionAction({
      bufferedDeliveries: input.bufferedDeliveries,
      bufferedSessionControls: input.bufferedSessionControls,
      commandInbox: input.commandInbox,
      deferDeliveries: input.deferDeliveries,
    });

    if (nextAction.kind === "authorization") {
      return nextAction;
    }

    if (nextAction.kind !== "delivery") {
      return { kind: nextAction.kind };
    }

    const deliver = nextAction.delivery;
    if (deliver === null) {
      return { kind: "closed" };
    }

    const routed = await routeDeliverToChildren({
      auth: deliver.auth,
      parentWritable: input.driverWritable,
      payloads: deliver.payloads,
      sessionState: input.sessionState,
    });

    if (routed.kind === "cancel-turn") {
      return { kind: "cancel-turn" };
    }

    if (routed.remainder === undefined) {
      // Fully routed to a descendant; keep waiting.
      continue;
    }

    return { deliver, kind: "turn", remainder: routed.remainder };
  }
}

async function waitForNextSessionAction(input: {
  readonly bufferedDeliveries: DeliverHookPayload[];
  readonly bufferedSessionControls: Array<"clear" | "compact" | "expired" | "reset">;
  readonly commandInbox: SessionCommandInbox;
  readonly deferDeliveries?: boolean;
}): Promise<NextSessionAction> {
  const pendingSessionControl = input.bufferedSessionControls.shift();
  if (pendingSessionControl !== undefined) {
    return { kind: pendingSessionControl };
  }

  if (
    input.deferDeliveries !== true &&
    !input.commandInbox.hasReadyAuthorization() &&
    input.bufferedDeliveries.length > 0
  ) {
    return {
      delivery: takeBufferedTurnDelivery(input.bufferedDeliveries),
      kind: "delivery",
    };
  }

  while (true) {
    const { result: first, source } = await input.commandInbox.nextWithSource();
    input.commandInbox.consumeNext();

    if (source === "authorization") {
      if (first.done) {
        return { closed: true, kind: "authorization", payloads: [] };
      }
      return {
        closed: false,
        kind: "authorization",
        payloads: first.value.kind === "deliver" ? first.value.payloads : [],
      };
    }

    if (first.done) {
      return { delivery: null, kind: "delivery" };
    }

    let decoded: DecodedSessionInbox;
    try {
      decoded = decodeSessionInbox(first.value);
    } catch (error) {
      if (!(error instanceof SessionInboxWireError)) throw error;
      // A lost delivery with an operator-visible signal is the designed
      // failure; reinterpreting an unknown payload is the bug. Stay parked.
      await reportDroppedWirePayloadStep({ detail: error.message, family: "session-inbox" });
      continue;
    }

    if (decoded.kind === "session-timeout") {
      return { kind: "expired" };
    }

    if (decoded.kind === "clear" || decoded.kind === "compact" || decoded.kind === "reset") {
      return { kind: decoded.kind };
    }

    if (decoded.kind === "cancel") {
      continue;
    }

    if (input.deferDeliveries === true) {
      input.bufferedDeliveries.push(decoded);
      continue;
    }
    return { delivery: decoded, kind: "delivery" };
  }
}

function takeBufferedTurnDelivery(bufferedDeliveries: DeliverHookPayload[]): DeliverHookPayload {
  const first = bufferedDeliveries.shift();
  if (first === undefined) {
    throw new Error("Cannot take a turn delivery from an empty buffer.");
  }

  const turnDeliveries = [first];
  let caller = first.caller;
  while (bufferedDeliveries.length > 0) {
    const next = bufferedDeliveries[0];
    if (next === undefined || (caller !== undefined && next.caller !== undefined)) {
      break;
    }

    const delivery = bufferedDeliveries.shift();
    if (delivery === undefined) {
      throw new Error("Buffered turn delivery disappeared while partitioning.");
    }
    turnDeliveries.push(delivery);
    caller ??= delivery.caller;
  }

  return coalesceDeliveries(turnDeliveries);
}
