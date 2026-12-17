# Cash-flow budget with Surplus sweep over zero-based envelopes

`dent` uses a planned-income cash-flow **Budget** (a default monthly template with per-month overrides) where unspent **Category** amounts sweep into monthly **Surplus** for **Debt** payoff, paired with distinct **Account**, **Debt**, and **Transfer** entities. This directly answers "how much extra can I throw at debt and when am I debt-free?" without requiring users to reconcile every checking-account dollar into rollover envelopes.

## Considered Options

- **YNAB-style zero-based envelopes**: Forces manual allocation of only cash-on-hand with category rollovers, which adds bookkeeping friction and decouples monthly budgeting from long-horizon **Debt-Free Date** projections.
- **Multi-month sinking-fund rollovers**: Useful for irregular bills, but adds rollover ledger complexity; v1 covers this with per-month **Budget** overrides and an optional "Buffer / Savings" **Category**.

## Consequences

- **Payoff Plan** projections assume budgeted spending on carried-balance credit cards is self-funded (paid in full on top of debt payments) and model one fixed APR per **Debt** in v1.
- Inter-account movements and debt payments are modeled as **Transfers** so credit card spending and credit card payments are never double-counted.
