# Vonix T11 QA Checklist

## Campaigns

- Create a live campaign in OPS and confirm it appears in the app within 60 seconds.
- Edit and pause a campaign, then confirm the paused campaign disappears.
- Confirm up to 4 cards are shown, auto-rotate every 4.5 seconds, and touch/swipe pauses rotation.
- Dismiss a placement and confirm it does not reappear during the same session.
- Tap a campaign and confirm it opens the merchant, vertical, or valid app route.
- Confirm an uploaded R2 image renders; confirm fake image bytes are rejected.

## Pricing and checkout

- Check delivery quotes at three distances produce explainable different totals.
- Check out-of-area and closed-store states.
- Enter a valid promo code and confirm the server quote and order total both reduce.
- Enter an invalid or expired code and confirm a machine-readable reason is shown.

## Business saves

- Save organization, branch, category, product, and delivery pricing.
- Confirm each successful save shows "Saved" only after the backend returns.
- Confirm offline and failed requests show an error and never claim success.
- Repeat one save rapidly and confirm it is not submitted twice.

## Onboarding and legal

- Complete organization setup before KYC and verify direct KYC submission fails without it.
- Create an OPS partner with organization name, category, address, owner, and contact fields.
- Open a consumer store and confirm the Organization & Legal Info sheet uses real database fields.
- Confirm Owner ID document photos and raw personal ID values are never returned to consumer APIs.

## Stability

- Background and foreground Vonix and Vonix Business 10 times quickly.
- Confirm neither app flashes the startup splash or loses the current screen.
- Confirm Home/order polling stops while backgrounded and refreshes once on return.
- Verify cached session state survives a short network timeout.
