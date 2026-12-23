/**
 * @module webhooks
 * @description Webhook registration methods + the signature verification helper.
 */

import crypto from 'node:crypto';
import { pathSegment, type Http } from './client.js';
import type { RegisterWebhookInput, VerifyWebhookInput } from './types.js';

/** One product↔event pairing an endpoint subscribes to. */
export interface WebhookEventRef {
  product: 'business_hours' | 'scheduled_jobs';
  event: string;
}
export interface RegisterEndpointInput {
  url: string;
  events: WebhookEventRef[];
}

export class WebhooksClient {
  constructor(private http: Http) {}

  // ── Endpoints (recommended): one URL subscribes to many events ──────────

  /** Register an endpoint (one URL) for many events. The signing secret is
   *  returned exactly once. */
  async registerEndpoint(input: RegisterEndpointInput): Promise<{ endpoint_id: string; url: string; events: WebhookEventRef[]; secret: string }> {
    return this.http.request('POST', '/v1/webhooks/endpoints', { body: input });
  }
  async listEndpoints(): Promise<unknown> {
    return this.http.request('GET', '/v1/webhooks/endpoints');
  }
  /** Edit an endpoint in place. The URL and signing secret are preserved; the
   *  `events` array (when given) fully replaces the endpoint's event set. */
  async updateEndpoint(endpointId: string, changes: { url?: string; is_active?: boolean; events?: WebhookEventRef[] }): Promise<unknown> {
    return this.http.request('PATCH', `/v1/webhooks/endpoints/${pathSegment(endpointId)}`, { body: changes });
  }
  async deleteEndpoint(endpointId: string): Promise<unknown> {
    return this.http.request('DELETE', `/v1/webhooks/endpoints/${pathSegment(endpointId)}`);
  }
  async testEndpoint(endpointId: string): Promise<unknown> {
    return this.http.request('POST', `/v1/webhooks/endpoints/${pathSegment(endpointId)}/test`);
  }
  async endpointDeliveries(endpointId: string): Promise<unknown> {
    return this.http.request('GET', `/v1/webhooks/endpoints/${pathSegment(endpointId)}/deliveries`);
  }

  // ── Single-event (legacy): kept for back-compat; prefer endpoints ───────

  /** @deprecated Prefer {@link registerEndpoint}. Register a single-event webhook. */
  async register(input: RegisterWebhookInput): Promise<{ id: string; secret: string }> {
    return this.http.request('POST', '/v1/webhooks', { body: input });
  }
  async list(): Promise<unknown> {
    return this.http.request('GET', '/v1/webhooks');
  }
  async delete(id: string): Promise<unknown> {
    return this.http.request('DELETE', `/v1/webhooks/${pathSegment(id)}`);
  }
  async test(id: string): Promise<unknown> {
    return this.http.request('POST', `/v1/webhooks/${pathSegment(id)}/test`);
  }
  async deliveries(id: string): Promise<unknown> {
    return this.http.request('GET', `/v1/webhooks/${pathSegment(id)}/deliveries`);
  }
}

/**
 * Verify a Netsware webhook signature.
 *
 * Recomputes `HMAC-SHA256(secret, `${timestamp}.${body}`)` and compares it to
 * the provided signature in constant time, and rejects deliveries older than
 * `toleranceSeconds` (replay protection).
 *
 * ```ts
 * app.post('/webhooks', (req, res) => {
 *   const ok = verifyWebhook({
 *     payload: req.rawBody, // raw string preferred
 *     signature: req.headers['x-netsware-signature'],
 *     timestamp: req.headers['x-netsware-timestamp'],
 *     secret: process.env.NETSWARE_WEBHOOK_SECRET,
 *   });
 *   if (!ok) return res.status(401).send('Invalid signature');
 *   // handle event…
 * });
 * ```
 */
export function verifyWebhook(input: VerifyWebhookInput): boolean {
  const { payload, signature, timestamp, secret, toleranceSeconds = 300 } = input;
  if (!signature || timestamp === undefined || !secret) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > toleranceSeconds) return false;

  // Sign over the RAW timestamp header value (byte-exact with what the server
  // signed), not its numeric-normalized form.
  const tsRaw = String(timestamp);
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const expectedHex = crypto.createHmac('sha256', secret).update(`${tsRaw}.${body}`).digest('hex');
  const provided = signature.startsWith('sha256=') ? signature.slice(7) : signature;

  const a = Buffer.from(expectedHex);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
