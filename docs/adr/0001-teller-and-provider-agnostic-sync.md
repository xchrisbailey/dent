# Provider-agnostic bank sync with Teller.io and manual/CSV fallback

Bank syncing sits behind a provider-agnostic sync interface with first-class manual and CSV/OFX support, using Teller.io's free Developer tier as the initial live-sync provider instead of Plaid. This keeps personal self-hosting free while ensuring unsupported loans or credit unions never block debt tracking.

## Considered Options

- **Plaid (Trial plan)**: Free up to 10 Production Items with Liabilities (APR/min payment) included, but removing a broken Item never frees a slot—re-linking burns the 10-slot lifetime cap permanently and forces Pay-as-you-go billing.
- **SimpleFIN Bridge**: Broad US coverage via MX and a very simple read-only JSON API, but costs $15/year rather than $0; easy to add as a second adapter later.
- **Manual CSV/OFX only**: $0 and zero third parties, but too much ongoing friction for daily budgeting.

## Consequences

- Teller.io does not expose APR or minimum payment, so Debt terms are entered manually (and synced Accounts update balances and Transactions).
- Teller.io requires a client mTLS certificate and private key (stored outside SQLite with `0600` permissions) plus encrypted access tokens at rest.
