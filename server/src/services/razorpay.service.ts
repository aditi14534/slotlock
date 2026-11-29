import crypto from 'node:crypto';
import Razorpay from 'razorpay';

// ---------------------------------------------------------------------------
// Mock vs real Razorpay order creation
// ---------------------------------------------------------------------------
// When the RAZORPAY_KEY_ID env var is missing or still has the placeholder
// value, we return a deterministic mock order object so the checkout flow
// can be developed and tested locally without hitting the Razorpay API.
// ---------------------------------------------------------------------------

interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
}

function isMockMode(): boolean {
  const key = process.env.RAZORPAY_KEY_ID;
  return !key || key.startsWith('rzp_test_placeholder');
}

/**
 * Create a Razorpay order (or a mock one when running with placeholder keys).
 *
 * Interview note – The SDK's `orders.create` call is a server-to-server REST
 * call that creates an "order" on Razorpay. The returned `order.id` is passed
 * to the front-end Razorpay Checkout widget so Razorpay can link the payment
 * back to this order.
 */
export async function createRazorpayOrder(
  amountInPaise: number,
  receipt: string,
): Promise<RazorpayOrder> {
  if (isMockMode()) {
    return {
      id: 'order_mock_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14),
      amount: amountInPaise,
      currency: 'INR',
      receipt,
    };
  }

  const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID!,
    key_secret: process.env.RAZORPAY_KEY_SECRET!,
  });

  const order = await razorpay.orders.create({
    amount: amountInPaise,
    currency: 'INR',
    receipt,
  });

  return {
    id: order.id,
    amount: Number(order.amount),
    currency: order.currency,
    receipt: order.receipt ?? receipt,
  };
}

// ---------------------------------------------------------------------------
// Webhook signature verification
// ---------------------------------------------------------------------------
// Razorpay signs every webhook POST with HMAC-SHA256 using the webhook secret
// and sends the hex digest in the `x-razorpay-signature` header.
//
// Interview note – We use `crypto.timingSafeEqual` instead of `===` to avoid
// timing-side-channel attacks where an attacker could guess the signature one
// byte at a time by measuring how long the comparison takes.
// ---------------------------------------------------------------------------

/**
 * Verify that a webhook payload was genuinely sent by Razorpay.
 */
export function verifyWebhookSignature(
  rawBody: Buffer,
  signature: string,
): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    console.error('RAZORPAY_WEBHOOK_SECRET is not set – rejecting webhook');
    return false;
  }

  const expectedDigest = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  // timingSafeEqual requires both buffers to have the same length.
  // If the caller sends a malformed or truncated signature we reject early.
  const expectedBuf = Buffer.from(expectedDigest, 'utf-8');
  const receivedBuf = Buffer.from(signature, 'utf-8');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}
