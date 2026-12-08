import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Checks the `X-APIWings-Signature` header of a webhook delivery (`t=<ms>,v1=<hex>`):
 * HMAC-SHA256 with your webhook secret over `${t}.${rawBody}`, sent less than `toleranceSeconds` ago.
 *
 * Pass the raw request body exactly as received (before JSON.parse), as a string or bytes.
 * Server-side only: it uses node:crypto (Node.js, Bun, Deno and most serverless runtimes).
 */
export function verifyWebhook(
  secret: string,
  signatureHeader: string | null | undefined,
  rawBody: string | Uint8Array,
  toleranceSeconds = 300,
  nowMs = Date.now(),
): boolean {
  if (!signatureHeader) return false;
  const parts: Record<string, string> = {};
  for (const p of signatureHeader.split(",")) {
    const i = p.indexOf("=");
    if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  const t = Number(parts.t);
  if (!Number.isFinite(t) || t <= 0 || !parts.v1 || Math.abs(nowMs - t) > toleranceSeconds * 1000) return false;
  const body = typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
  const got = Buffer.from(parts.v1);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** The JSON body of every delivery */
export interface WebhookEvent<T = Record<string, unknown>> {
  /** Unique per event; redeliveries keep it, so use it to ignore duplicates */
  id: string;
  /** post.published, post.failed, account.disconnected, account.expiring or webhook.test (open list) */
  event: string;
  created_at: string;
  data: T;
}
