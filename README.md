# @apiwings/sdk

TypeScript client for the [APIWings](https://apiwings.com) API: publish to Instagram, Facebook, Threads, LinkedIn, TikTok, YouTube, Bluesky, X and Pinterest with one request. The types are generated from the published OpenAPI spec, and the client is a thin layer over `fetch` with no dependencies.

```bash
npm install @apiwings/sdk
```

```ts
import { ApiWings, ApiWingsError } from "@apiwings/sdk";

const aw = new ApiWings({
  apiKey: process.env.APIWINGS_API_KEY!, // aw_test_… or aw_live_…, from the dashboard
});

try {
  const post = await aw.posts.create({
    profile_id: "PROFILE_ID",
    content: "Hello from APIWings",
    platforms: [{ platform: "bluesky" }, { platform: "linkedin" }],
    idempotency_key: crypto.randomUUID(),
  });
  console.log(post.id, post.status);
} catch (e) {
  if (e instanceof ApiWingsError) console.error(e.status, e.code, e.message, e.requestId, e.docUrl);
  else throw e;
}
```

### Webhooks

```ts
import { verifyWebhook } from "@apiwings/sdk/webhooks";

// rawBody: the request body exactly as received, before JSON.parse
if (!verifyWebhook(process.env.APIWINGS_WEBHOOK_SECRET!, req.headers["x-apiwings-signature"], rawBody)) {
  return res.status(400).end();
}
const event = JSON.parse(rawBody); // { id, event: "post.published", created_at, data }
```

Deliveries are retried for about 45 hours; use `event.id` to ignore duplicates.

- **Keys:** create them in the dashboard under **API keys**. A test key (`aw_test_`) validates everything and simulates publishing, so nothing reaches the networks. A live key (`aw_live_`) publishes for real. Keep keys on your server, never in a browser or a mobile app.
- **Errors:** every failure is an `ApiWingsError` with `status`, `code` (`auth_expired`, `rate_limited`, `media_invalid`, `platform_rejected`, `platform_down`, `validation_failed`, `spend_cap_reached`, `plan_limit`), `platformMessage`, `requestId` and `docUrl`.
- **Node 18 or later** (it uses the global `fetch`). You can pass your own `fetch` in the options.

Documentation: [quickstart](https://apiwings.com/docs/quickstart) · [API reference](https://apiwings.com/docs/api) · support@apiwings.com

MIT License · LV Tech Labs, S.L.U.
