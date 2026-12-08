import type { components, operations } from "./schema.js";

export type { components, operations, paths } from "./schema.js";

type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;
// `requestBody?:` (optional body in OpenAPI) must match too, or the type collapses to never
type Body<K extends keyof operations> = operations[K] extends { requestBody?: infer R } ? Json<NonNullable<R>> : never;
type Responses<K extends keyof operations> = operations[K]["responses"];
type SuccessCode = 200 | 201 | 202;
type Result<K extends keyof operations> = Json<Responses<K>[Extract<keyof Responses<K>, SuccessCode>]>;
type Query<K extends keyof operations> = operations[K]["parameters"] extends { query?: infer Q } ? NonNullable<Q> : never;

export type Post = components["schemas"]["Post"];
export type CreatePost = components["schemas"]["CreatePost"];

/** Error body of every non-2xx response: `{ code, error, platform_message?, request_id, doc_url }`. */
export class ApiWingsError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly platformMessage?: string,
    readonly requestId?: string,
    /** Where this error is explained (the network's page when the network raised it) */
    readonly docUrl?: string,
  ) {
    super(message);
    this.name = "ApiWingsError";
  }
}

export interface ClientOptions {
  apiKey: string;
  /** Defaults to https://api.apiwings.com */
  baseUrl?: string;
  /** Injectable for tests and non-Node runtimes */
  fetch?: typeof fetch;
}

type Params = { path?: Record<string, string>; query?: object; body?: unknown; headers?: Record<string, string> };

export class ApiWings {
  private readonly baseUrl: string;
  private readonly key: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error("apiKey is required");
    this.key = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? "https://api.apiwings.com").replace(/\/+$/, "");
    this.fetchFn = opts.fetch ?? fetch;
  }

  private async request<T>(method: string, path: string, p: Params = {}): Promise<T> {
    let url = path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(p.path?.[k] ?? ""));
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(p.query ?? {})) if (v !== undefined) q.set(k, String(v));
    if ([...q].length) url += `?${q}`;
    const res = await this.fetchFn(this.baseUrl + url, {
      method,
      headers: {
        authorization: `Bearer ${this.key}`,
        ...(p.body !== undefined ? { "content-type": "application/json" } : {}),
        ...p.headers,
      },
      body: p.body !== undefined ? JSON.stringify(p.body) : undefined,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      throw new ApiWingsError(
        res.status, data?.code ?? "unknown", data?.error ?? res.statusText, data?.platform_message, res.headers.get("x-request-id") ?? data?.request_id ?? undefined, data?.doc_url,
      );
    }
    return data as T;
  }

  profiles = {
    create: (body: Body<"createProfile">) => this.request<Result<"createProfile">>("POST", "/v1/profiles", { body }),
    list: (query?: Query<"listProfiles">) => this.request<Result<"listProfiles">>("GET", "/v1/profiles", { query }),
    get: (id: string) => this.request<Result<"getProfile">>("GET", "/v1/profiles/{id}", { path: { id } }),
    delete: (id: string) => this.request<void>("DELETE", "/v1/profiles/{id}", { path: { id } }),
    /** Hosted OAuth link for the end user to connect a network */
    connect: (id: string, platform: string, body?: Body<"connectAccount">) =>
      this.request<Result<"connectAccount">>("POST", "/v1/profiles/{id}/connect/{platform}", { path: { id, platform }, body }),
    accounts: (id: string) => this.request<Result<"listAccounts">>("GET", "/v1/profiles/{id}/accounts", { path: { id } }),
  };

  accounts = {
    disconnect: (id: string) => this.request<void>("DELETE", "/v1/accounts/{id}", { path: { id } }),
    publishOptions: (id: string) => this.request<Result<"getPublishOptions">>("GET", "/v1/accounts/{id}/publish-options", { path: { id } }),
    limits: (id: string) => this.request<Result<"getAccountLimits">>("GET", "/v1/accounts/{id}/limits", { path: { id } }),
  };

  posts = {
    /** `idempotency_key` is mandatory: retrying with the same key never publishes twice */
    create: (body: Body<"createPost">) => this.request<Result<"createPost">>("POST", "/v1/posts", { body }),
    /** Runs every check of create (each network's rules included) without creating or publishing anything */
    validate: (body: Body<"validatePost">) => this.request<Result<"validatePost">>("POST", "/v1/posts/validate", { body }),
    list: (query?: Query<"listPosts">) => this.request<Result<"listPosts">>("GET", "/v1/posts", { query }),
    get: (id: string) => this.request<Result<"getPost">>("GET", "/v1/posts/{id}", { path: { id } }),
    cancel: (id: string) => this.request<Result<"cancelPost">>("DELETE", "/v1/posts/{id}", { path: { id } }),
  };

  media = {
    /** Returns a presigned upload URL; PUT the file to it, then use the media id in a post */
    create: (body: Body<"createMedia">) => this.request<Result<"createMedia">>("POST", "/v1/media", { body }),
    get: (id: string) => this.request<Result<"getMedia">>("GET", "/v1/media/{id}", { path: { id } }),
  };

  /** White label of the hosted connect pages (name, logo, color); `null` clears a field */
  branding = {
    get: () => this.request<Result<"getBranding">>("GET", "/v1/branding"),
    set: (body: Body<"setBranding">) => this.request<Result<"setBranding">>("POST", "/v1/branding", { body }),
  };

  /** Usage in a calendar month (UTC): publications per network, video posts, paid-network cost, connected accounts */
  usage = {
    get: (query?: Query<"getUsage">) => this.request<Result<"getUsage">>("GET", "/v1/usage", { query }),
  };

  webhooks = {
    create: (body: Body<"createWebhook">) => this.request<Result<"createWebhook">>("POST", "/v1/webhooks", { body }),
    list: () => this.request<Result<"listWebhooks">>("GET", "/v1/webhooks"),
    delete: (id: string) => this.request<void>("DELETE", "/v1/webhooks/{id}", { path: { id } }),
    /** Deliveries of the last 30 days, newest first, with the exact body sent and the last attempt */
    deliveries: (id: string, query?: Query<"listWebhookDeliveries">) =>
      this.request<Result<"listWebhookDeliveries">>("GET", "/v1/webhooks/{id}/deliveries", { path: { id }, query }),
    /** Sends a `webhook.test` event to this webhook */
    test: (id: string) => this.request<Result<"testWebhook">>("POST", "/v1/webhooks/{id}/test", { path: { id } }),
    /** Sends a delivery again now, with the same body and `id` */
    redeliver: (id: string, deliveryId: string) =>
      this.request<Result<"redeliverWebhook">>("POST", "/v1/webhooks/{id}/deliveries/{delivery_id}/redeliver", { path: { id, delivery_id: deliveryId } }),
  };
}
