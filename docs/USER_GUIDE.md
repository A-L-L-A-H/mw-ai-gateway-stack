# CALO User Guide / Panduan Pengguna

CALO keeps the public contract simple: one API base URL, CALO-owned model IDs, and a key you can revoke. The street-level voice is part of the interface; balances, billing, routing, and failure states stay explicit.

## For API users / Untuk pengguna API

### 1. Create an account / Buat akun

Open [calo.e-isp.id](https://calo.e-isp.id), choose **Daftar / Register**, and create an account. No payment method is required to register. The first admin account must be seeded by the operator or created through the signed, one-time bootstrap process.

### 2. Issue and store an API key / Terbitkan dan simpan kunci API

Open **Kunci API / API Keys**, enter a label, and issue a key. CALO displays the full key once. Copy it directly into your local secret store; the browser and server keep only the hash after issuance. Revoke a lost key from the same page.

Do not paste API keys into source control, screenshots, support requests, or browser-visible examples.

### 3. Send a chat completion / Kirim chat completion

Use the same request format as an OpenAI-compatible chat completion, with the CALO API base URL and a CALO model ID:

```powershell
$env:CALO_API_KEY = "<your CALO key>"
curl.exe https://calo-api.e-isp.id/v1/chat/completions `
  -H "Authorization: Bearer $env:CALO_API_KEY" `
  -H "Content-Type: application/json" `
  -d '{"model":"calo-tuyul","messages":[{"role":"user","content":"Halo CALO"}]}'
```

Public model IDs:

- `calo-tuyul` — small, fast tasks.
- `calo-kilat` — latency-sensitive completion.
- `calo-santai` — conversational tasks.
- `calo-baperan` — persuasive and social copy.
- `calo-nembak` — creative exploration.
- `calo-preman` — heavier reasoning and code.
- `calo-sakti` — image-capable tasks when the configured route supports them.
- `calo-orang-dalem` — highest-complexity route when configured.

The API's `/v1/models` response is the authoritative current list. A public model ID does not guarantee a working engine route: the operator must configure and test each route before use. CALO may return `UPSTREAM_NOT_CONFIGURED` or `UPSTREAM_UNAVAILABLE` when the engine is not ready.

### 4. Use the Playground / Gunakan Playground

Sign in to the Studio, open **Playground**, choose a model, and send a prompt. Streaming responses are billed from the server-side ledger. The UI's client estimate is informational; the settled ledger is authoritative.

### 5. Understand balances / Pahami saldo

The console separates cash balance and promo balance. Requests reserve a bounded amount before contacting the engine and settle actual usage afterward. If an upstream request fails before serving content, the reserved hold is refunded. An account flagged for overdraft cannot start new requests until the operator resolves it.

## For flow builders / Untuk pembuat alur

Open **Alur / Flows** to load a starter graph, then open it in **Studio** to edit nodes and connections. Save stores the graph; Validate checks its structure.

A saved flow is callable through the chat endpoint by its alias:

```powershell
curl.exe https://calo-api.e-isp.id/v1/chat/completions `
  -H "Authorization: Bearer $env:CALO_API_KEY" `
  -H "Content-Type: application/json" `
  -d '{"model":"flow:<your-flow-alias>","messages":[{"role":"user","content":"Halo CALO"}]}'
```

The gateway walks the flow's model and fallback nodes in order, applies each node's timeout, and moves to the next candidate when one fails. A Guard node's prompt is prepended to the request. **Test Run** in the Studio now executes the flow against its configured models (when the engine is configured) and shows the first response, or reports that the graph has no model nodes.

**Current limits:** only the model, fallback and guard node types affect execution. Router conditions are not evaluated. If the engine is not configured, Test Run falls back to structure validation.

## Billing status / Status pembayaran

The billing page calculates the fee breakdown, creates a pending invoice, and — on deployments where Midtrans credentials are configured — opens a secure Midtrans checkout window. Choose a method, enter an amount, and press **Create invoice**. If a checkout button appears, follow it to pay via QRIS, e-wallet, or VA; the balance is credited automatically after Midtrans confirms payment. You can close the page while payment is processing; the Studio polls the invoice and updates the ledger when it is settled.

If no checkout button appears, the deployment has no payment gateway configured. In that case the invoice is confirmed manually by a CALO operator; keep the invoice number and contact support. Never transfer money for a pending invoice without a confirmed operator instruction.

The six accepted payment methods are QRIS, DANA, OVO, GoPay, ShopeePay, and Virtual Account. Cards, USDT and other crypto rails are not implemented yet.

## Usage and ledger history / Riwayat pemakaian

`GET /api/usage` and `GET /api/billing/ledger` return paginated lists. Both accept `limit` (default 50, maximum 1000) and `offset`:

```powershell
curl.exe "https://calo-api.e-isp.id/api/usage?limit=100&offset=0" -H "Cookie: <session cookie>"
```

The Studio console and billing pages show the first page of each list. Totals on the console come from the server-side aggregate, not from the returned page.

## Language / Bahasa

Use the **ID / EN** control in the top navigation to switch between Bahasa Indonesia and English. CALO model IDs and API field names remain unchanged.

## Troubleshooting

| What you see | What to do |
|---|---|
| `AUTH_INVALID_KEY` | Re-copy the key shown once at issuance, or issue a new key and revoke the old one. |
| `INSUFFICIENT_BALANCE` | The account has insufficient available balance. Top up through the Billing page's Midtrans checkout where available. |
| `QUOTA_EXCEEDED` / `daily quota exhausted` | The free tier's daily token quota for that model is used up. It resets each day, or the operator can raise the tier. |
| `UPSTREAM_NOT_CONFIGURED` | Contact the operator; the engine key or model route has not been configured. |
| `UPSTREAM_UNAVAILABLE` / timeout | Retry after the operator confirms engine health and route availability. Avoid retrying rapidly. |
| Studio login/API request returns a page instead of JSON | The operator should verify the Studio `/api/` reverse proxy and the edge API container health. |

## Operator setup / Panduan operator

See the repository [README](../README.md) for local installation, Coolify deployment, required secrets, service health checks, and known release limits. Open [API docs](https://calo-api.e-isp.id/docs) for the live endpoint contract.
