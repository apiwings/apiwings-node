import { describe, expect, it } from "vitest";
import { ApiWings, ApiWingsError } from "./index.js";

function fake(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

describe("ApiWings SDK", () => {
  it("sends the bearer key, JSON body and returns the typed result", async () => {
    const { calls, fetchFn } = fake(202, { id: "p1", status: "queued" });
    const aw = new ApiWings({ apiKey: "aw_test_x", baseUrl: "https://api.example.com/", fetch: fetchFn });
    const post = await aw.posts.create({
      profile_id: "00000000-0000-0000-0000-000000000000", content: "hello", idempotency_key: "k1",
      platforms: [{ platform: "bluesky" }],
    } as never);
    expect(post).toMatchObject({ id: "p1" });
    expect(calls[0]!.url).toBe("https://api.example.com/v1/posts");
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer aw_test_x");
    expect(h["content-type"]).toBe("application/json");
    expect(JSON.parse(calls[0]!.init.body as string).idempotency_key).toBe("k1");
  });

  it("fills path parameters (encoded) and query strings, skipping undefined", async () => {
    const { calls, fetchFn } = fake(200, { data: [] });
    const aw = new ApiWings({ apiKey: "k", fetch: fetchFn });
    await aw.posts.list({ limit: 5, profile_id: undefined } as never);
    await aw.posts.get("a/b");
    expect(calls[0]!.url).toBe("https://api.apiwings.com/v1/posts?limit=5");
    expect(calls[1]!.url).toBe("https://api.apiwings.com/v1/posts/a%2Fb");
  });

  it("profiles.connect: the body is optional and typed (no casts)", async () => {
    const { calls, fetchFn } = fake(200, { connect_url: "https://connect.example/x" });
    const aw = new ApiWings({ apiKey: "k", fetch: fetchFn });
    const link = await aw.profiles.connect("p1", "bluesky", { redirect_url: "https://app.example.com/done" });
    await aw.profiles.connect("p1", "linkedin");
    expect(link).toMatchObject({ connect_url: "https://connect.example/x" });
    expect(calls[0]!.url).toBe("https://api.apiwings.com/v1/profiles/p1/connect/bluesky");
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ redirect_url: "https://app.example.com/done" });
    expect(calls[1]!.init.body).toBeUndefined();
  });

  it("usage: GET /v1/usage with an optional month", async () => {
    const { calls, fetchFn } = fake(200, { month: "2026-10", posts: { total: 3, published: 2, failed: 1 } });
    const aw = new ApiWings({ apiKey: "k", fetch: fetchFn });
    expect(await aw.usage.get({ month: "2026-10" })).toMatchObject({ month: "2026-10", posts: { total: 3 } });
    await aw.usage.get();
    expect(calls.map((c) => c.url)).toEqual(["https://api.apiwings.com/v1/usage?month=2026-10", "https://api.apiwings.com/v1/usage"]);
    expect(calls[0]!.init.method).toBe("GET");
  });

  it("webhooks: deliveries (paged), test and redeliver hit the right paths", async () => {
    const { fetchFn, calls } = fake(200, { data: [], next_before: null });
    const aw = new ApiWings({ apiKey: "k", fetch: fetchFn });
    await aw.webhooks.deliveries("w1", { limit: 10, before: "2026-11-26T10:00:00Z" });
    await aw.webhooks.test("w1");
    await aw.webhooks.redeliver("w1", "d1");
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ["GET", "https://api.apiwings.com/v1/webhooks/w1/deliveries?limit=10&before=2026-11-26T10%3A00%3A00Z"],
      ["POST", "https://api.apiwings.com/v1/webhooks/w1/test"],
      ["POST", "https://api.apiwings.com/v1/webhooks/w1/deliveries/d1/redeliver"],
    ]);
  });

  it("throws ApiWingsError with code, platform message and request id", async () => {
    const { fetchFn } = fake(429, { code: "rate_limited", error: "Slow down", platform_message: "too many", request_id: "req-1", doc_url: "https://apiwings.com/docs#errors" }, { "x-request-id": "req-1" });
    const aw = new ApiWings({ apiKey: "k", fetch: fetchFn });
    const err = await aw.accounts.limits("acc").catch((e) => e);
    expect(err).toBeInstanceOf(ApiWingsError);
    expect(err).toMatchObject({ status: 429, code: "rate_limited", platformMessage: "too many", requestId: "req-1", docUrl: "https://apiwings.com/docs#errors" });
  });

  it("handles empty 204 responses and requires an API key", async () => {
    const { fetchFn } = fake(204, undefined);
    await expect(new ApiWings({ apiKey: "k", fetch: fetchFn }).webhooks.delete("w")).resolves.toBeUndefined();
    expect(() => new ApiWings({ apiKey: "" })).toThrow(/apiKey/);
  });
});

describe("verifyWebhook", async () => {
  const { verifyWebhook } = await import("./webhooks.js");
  const { createHmac } = await import("node:crypto");
  const secret = "whsec_test";
  const body = JSON.stringify({ id: "evt_1", event: "post.published", created_at: "2026-12-08T10:00:00Z", data: {} });
  const t = 1_800_000_000_000;
  const header = `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

  it("accepts a valid signature, as a string or as bytes", () => {
    expect(verifyWebhook(secret, header, body, 300, t + 1000)).toBe(true);
    expect(verifyWebhook(secret, header, new TextEncoder().encode(body), 300, t + 1000)).toBe(true);
  });
  it("rejects a changed body, a wrong secret, an old timestamp or a missing header", () => {
    expect(verifyWebhook(secret, header, body + " ", 300, t)).toBe(false);
    expect(verifyWebhook("other", header, body, 300, t)).toBe(false);
    expect(verifyWebhook(secret, header, body, 300, t + 301_000)).toBe(false);
    expect(verifyWebhook(secret, null, body)).toBe(false);
    expect(verifyWebhook(secret, "t=abc,v1=", body)).toBe(false);
  });
});
