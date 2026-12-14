# Shams Tex — server-side price check

`verifyOrderPrices` runs on every write to `orders/{orderId}`. When items,
totals or the payment method change, it re-checks each unit price (product and
companion material) against the catalogue for the customer's role
(customer → retail/offer price, merchant → wholesale), keeps the price an order
already had (`orderPriceLocks/{orderId}`), recomputes `total`, `initialTotal`,
`pendingStaffTotal`, `pendingStaffOriginalTotal`, `paymentFee`, `totalWithFee`
with the app's own formulas, and fixes anything that doesn't match.
Every correction is recorded in `price_audit`. Correct orders are not written.

Tests: `cd functions && npm ci && npm test`

Deploy (Google Cloud Shell, signed in as the project owner):

```
git clone https://github.com/abo3bed994-eng/shams-final-claude.git
cd shams-final-claude/functions && npm ci && cd ..
npx -y firebase-tools@latest deploy --only functions --project shamstexapp
```
