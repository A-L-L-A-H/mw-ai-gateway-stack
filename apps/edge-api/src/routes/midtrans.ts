import type { AppConfig } from '../config.ts';
import { sha256 } from '../security.ts';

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
  }
): Promise<MidtransSnapTokenResponse> {
  if (!config.midtransClientKey || !config.midtransServerKey) {
    throw new Error('Midtrans credentials not configured');
  }

  const base = getMidtransBase(config);
  const response = await fetch(`${base}/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': getAuthHeader(config),
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      transaction_details: {
        order_id: params.orderId,
        gross_amount: params.amountIdr,
      },
      customer_details: {
        email: params.customerEmail,
        first_name: params.customerName ?? 'CALO User',
      },
      enabled_payments: ['qris', 'gopay', 'shopeepay', 'dana', 'ovo', 'bca_va', 'bni_va', 'bri_va', 'mandiri_va', 'cimb_va', 'permata_va', 'other_va'],
      callbacks: {
        finish: `${new URL('/billing', 'https://calo.e-isp.id').href}`,
        error: `${new URL('/billing', 'https://calo.e-isp.id').href}?status=error`,
        pending: `${new URL('/billing', 'https://calo.e-isp.id').href}?status=pending`,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Midtrans API error: ${response.status} ${errorText}`);
  }

  const data = await response.json() as MidtransSnapTokenResponse;
  return data;
}

export function verifyMidtransSignature(
  payload: MidtransChargeResponse,
  serverKey: string
): boolean {
  const signatureString = payload.order_id + payload.status_code + payload.gross_amount + serverKey;
  const expectedSignature = sha256(signatureString);
  return expectedSignature === payload.signature_key;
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