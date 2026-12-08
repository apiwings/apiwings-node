// Run: APIWINGS_API_KEY=aw_test_… PROFILE_ID=… npx tsx examples/publish.ts
import { ApiWings, ApiWingsError } from "../src/index.js";

const aw = new ApiWings({ apiKey: process.env.APIWINGS_API_KEY!, baseUrl: process.env.APIWINGS_BASE_URL });

try {
  const post = await aw.posts.create({
    profile_id: process.env.PROFILE_ID!,
    content: "Hello from the APIWings SDK",
    platforms: [{ platform: "bluesky" }],
    idempotency_key: crypto.randomUUID(),
  } as Parameters<typeof aw.posts.create>[0]);
  console.log(post);
} catch (e) {
  if (e instanceof ApiWingsError) console.error(e.status, e.code, e.message, e.requestId);
  else throw e;
}
