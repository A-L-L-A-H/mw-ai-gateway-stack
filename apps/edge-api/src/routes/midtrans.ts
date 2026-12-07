import { createHash } from 'node:crypto';
import type { AppConfig } from '../config.ts';
import { safeEqualHex } from '../security.ts';

export interface MidtransSnapTokenResponse {
  token: string;
  redirect_url: string;
}

export interface MidtransChargeResponse {
  transaction_id: string;
  order_id: string;
  gross_amount: string;
  payment_type: string;
  transaction_time: string;
  transaction_status: string;
  fraud_status: string;
  status_code: string;
  signature_key: string;
}

const MIDTRANS_SANDBOX_BASE = 'https://app.sandbox.midtrans.com/snap/v1';
const MIDTRANS_PRODUCTION_BASE = 'https://app.midtrans.com/snap/v1';

function getMidtransBase(config: AppConfig): string {
  return config.midtransIsProduction ? MIDTRANS_PRODUCTION_BASE : MIDTRANS_SANDBOX_BASE;
}

function getAuthHeader(config: AppConfig): string {
  const serverKey = config.midtransServerKey ?? '';
  return 'Basic ' + Buffer.from(serverKey + ':').toString('base64');
}

export async function createMidtransSnapToken(
  config: AppConfig,
  params: {
    orderId: string;
    amountIdr: number;
    customerEmail: string;
    customerName?: string;
    /** Optional explicit channel list; omit to let Snap Preferences decide. */
    enabledPayments?: string[];
  }
): Promise<MidtransSnapTokenResponse> {
  // Snap creation only needs the Server Key; the Client Key is used by Snap.js in the browser.
  if (!config.midtransServerKey) {
    throw new Error('Midtrans server key not configured');
  }

  const base = getMidtransBase(config);
  const body: Record<string, unknown> = {
    transaction_details: {
      order_id: params.orderId,
      gross_amount: params.amountIdr,
    },
    customer_details: {
      email: params.customerEmail,
      first_name: params.customerName ?? 'CALO User',
    },
    callbacks: {
      finish: 'https://calo.e-isp.id/#/billing',
      error: 'https://calo.e-isp.id/#/billing?status=error',
      pending: 'https://calo.e-isp.id/#/billing?status=pending',
    },
  };
  // The Studio is a hash router; explicit callbacks avoid Midtrans redirecting to a 404 path.
  if (params.enabledPayments && params.enabledPayments.length > 0) {
    body.enabled_payments = params.enabledPayments;
  }
  const response = await fetch(`${base}/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': getAuthHeader(config),
      'Accept': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Midtrans API error: ${response.status} ${errorText}`);
  }

  const data = await response.json() as MidtransSnapTokenResponse;
  return data;
}

/**
 * Midtrans notification signature (28 Oct 2026 spec):
 * SHA512(order_id + status_code + gross_amount + Signature Secret Key).
 * The Signature Secret Key is separate from the Server Key used for API calls.
 */
export function verifyMidtransSignature(
  payload: MidtransChargeResponse,
  signatureSecretKey: string
): boolean {
  const signatureString = payload.order_id + payload.status_code + payload.gross_amount + signatureSecretKey;
  const expectedSignature = createHash('sha512').update(signatureString).digest('hex');
  return safeEqualHex(expectedSignature, payload.signature_key ?? '');
}

export function isSuccessfulPayment(payload: MidtransChargeResponse): boolean {
  return payload.transaction_status === 'settlement' ||
    (payload.transaction_status === 'capture' && payload.fraud_status === 'accept');
}

export function isPendingPayment(payload: MidtransChargeResponse): boolean {
  return payload.transaction_status === 'pending';
}

export function isFailedPayment(payload: MidtransChargeResponse): boolean {
  return payload.transaction_status === 'deny' ||
    payload.transaction_status === 'cancel' ||
    payload.transaction_status === 'expire' ||
    (payload.transaction_status === 'capture' && payload.fraud_status === 'deny');
}