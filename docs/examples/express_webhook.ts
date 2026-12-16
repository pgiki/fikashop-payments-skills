/**
 * Express example: unified fikashop webhook receiver (Stripe-style envelope).
 *
 * This file is framework-free so it typechecks without Express installed.
 * Wire it into Express with the raw body parser so HMAC matches raw bytes:
 *
 *   // npm install express
 *   import express from 'express';
 *   import { handleFikashopWebhook } from './express_webhook.js';
 *
 *   const app = express();
 *   app.post('/webhooks/fikashop', express.raw({ type: 'application/json' }), async (req, res) => {
 *     const result = await handleFikashopWebhook({
 *       rawBody: req.body as Buffer,
 *       headers: req.headers,
 *     });
 *     res.status(result.statusCode).json(result.body);
 *   });
 *
 * Prefer this over any flat `{ invoice_id, status }` payloads — use unified envelopes only.
 */
import { handleFikashopWebhook } from './webhook-host-handler.js';

export { handleFikashopWebhook };
