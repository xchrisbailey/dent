# dent

A self-hosted personal budgeting and debt payoff system built around turning monthly cash-flow surplus into the fastest path to being debt-free.

## Language

**Account**:
A financial container (checking, savings, credit card, or loan), either synced or manual, that holds a balance and optional **Transactions**.
_Avoid_: bank connection, item, wallet

**Debt**:
A payoff obligation (such as a credit card balance or loan) with a principal balance, APR, minimum payment, and due date, either linked 1:1 to a liability **Account** or tracked standalone.
_Avoid_: liability, balance

**Transaction**:
A single money movement recorded in an **Account**, classified as spending, income, or a **Transfer**.
_Avoid_: entry, charge, expense

**Transfer**:
A **Transaction** moving money between two of the owner's own **Accounts** (including payments toward a **Debt**), excluded from **Category** spending so money is not double-counted.
_Avoid_: payment, internal transaction

**Category**:
A spending bucket into which a spending **Transaction** is sorted.
_Avoid_: tag, label, envelope

**Budget**:
The monthly cash-flow plan—expected net income plus a monthly limit per **Category**—that determines how much **Surplus** is available for **Debt** payoff.
_Avoid_: plan, envelope

**Surplus**:
The money left over in a month after **Category** spending and minimum **Debt** payments, swept toward extra **Debt** payoff.
_Avoid_: leftover, extra cash, rollover

**Payoff Plan**:
The month-by-month payment schedule across all **Debts**, funded by minimum payments plus monthly **Surplus** according to a **Payoff Strategy**.
_Avoid_: schedule, forecast

**Payoff Strategy**:
The priority rule deciding which **Debt** receives extra **Surplus** first—either **Avalanche** (highest APR first) or **Snowball** (smallest balance first).
_Avoid_: method, mode

**Debt-Free Date**:
The projected month when every **Debt** reaches a zero balance under the current **Payoff Plan**.
_Avoid_: payoff date, target date
