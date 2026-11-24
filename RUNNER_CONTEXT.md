# Runner context for the console

What the Runner control room (`src/RunnerControl.js`, `src/runnerOps.js`,
`electron/ops.js`) needs to know about Runner as of 30 Oct 2026. Update this
file the same day anything in Runner changes what the control room reads.

The full spec for what the control room should do, written for a
non-technical operator: "Runner Control Room: What It Must Do"
(https://claude.ai/code/artifact/736f173c-d109-4d48-9328-a2ae90b44f1c).

## Where Runner is

- Code: `~/Documents/Jcommerce/runner` (was `dorm-dash-web` until 15 Oct;
  the venture's folder must point at the new path), GitHub `JadanSpencer/Runner`.
  Read-only from here. Build record: `PWA_HANDOFF.md`; payments: `PAYMENTS_SETUP.md`.
- Firebase project `dormdash-71035` (permanent ID; the app is now called
  Runner everywhere else). Firestore database `(default)`.
- Site: `https://uwi-runner.online` since 16 Oct 2026 (Cloudflare registrar
  and DNS; the A record `199.36.158.100` must stay DNS only, grey cloud). The
  old `https://dormdash-71035.web.app` keeps working. The server reads the
  address from `APP_URL` in `functions/.env.dormdash-71035` (the web build from
  `EXPO_PUBLIC_APP_URL`); read it from there, don't hard-code an address.
- On the web the sign-in (auth) domain is whichever Runner address the page is
  on (`services/firebase.ts` `RUNNER_HOSTS`). Every Runner address must be an
  Authorized domain in Firebase Auth, an allowed domain on the reCAPTCHA
  Enterprise key, and a redirect URI (`/__/auth/handler`) on the OAuth web
  client. A missing one makes Google sign-in hang on the loading screen.
- Launch order: the website (PWA) first, Android (`com.jcommerce.runner`) and
  iPhone later.

## Source of truth for lists

`functions/src/shared.ts` holds order statuses, `ACTIVE_STATUSES`,
`IN_DELIVERY_STATUSES`, `CancelReason`, `PaymentStatus`, and every time limit
(`PAY_WINDOW_MS` 10 min, `PENDING_TIMEOUT_MS` 30 min, `STORE_CONFIRM_MS`
10 min, idle runner 2 h + 30 min, offer waves 3 runners / 45 s / open at
wave 3, `SOLD_OUT_MAX_MS` 14 h). Read these from the Runner folder through
`electron/venture.js` instead of copying them. Show unknown values as amber.

## Data the control room reads

| Collection | Fields that matter |
| --- | --- |
| `orders` | `status`, `cancelReason`, `fulfilment` ('pickup' or absent), `paymentMethod` ('tokens' = coins, 'card'), `paymentStatus` (unpaid, reserved, awaiting_payment, paid, released, refunded_tokens, refunded_card), `verifiedAt` (server), `acceptedAt`, `paidAt`, `payDeadline`, `storeAskedAt`, `storeAnswerBy`, `readyAt`, `deliveredAt`, `deliveryMins`, `dasherPayoutJmd`, `platformFeeJmd`, `receipt.code`, `refundAttemptFailed`, `refundAttemptReason` ('network_error' = outcome unknown), `groupId` |
| `payments` | `status` (pending, verified, paid, credited, review, failed), `reviewReason` (amount_short_*, currency_*, status_*), `failReason` ('gateway_not_set_up'), `purpose` ('order' or 'tokens'), `amountJmd`, `createdAt` |
| `walletTx` | `type` (order_reserve, order_charge, order_payment, order_release, order_refund, order_refund_card, topup_card, late_payment_credit, admin_adjust), `amountJmd`, `orderId`, `note`, `createdAt` |
| `floatTx`, `storeFloats/{storeId}`, `dashers/{uid}.floatJmd` | Store and runner floats; negative store float = owed to the store |
| `stores` | `isOpen`, `hours`, `model`, `colorNo`, `estimatedTime`, `offersPickup`, `pickupPointId` |
| `users` | `role` (student, dasher, store, admin), `dasherStatus` (pending, verified, rejected), `isActive`, `storeId` (store logins), `pushToken` (presence only); for the Sign-ups tab (`src/Signups.js`, `ops.js signups()`): `name`, `createdAt`, `university`, `referredBy` (invite code), `signupSource` (link tag or app, since 24 Nov 2026: Runner `services/signupSource.ts`), `signupVia` (web, pwa, android, ios), `signupMethod` (email, google) |
| `wallets` (sign-ups) | `referralCode` (to find who an invite code belongs to), `launchCode`, `confirmedSpendJmd`, `referralsJoined` |
| `dashers` | `isOnline`, `activeOrderId(s)`, `lastSeenAt`, `offlineReason` |
| `publicStats/app` | `onlineDashers` |
| `launchCodes/{code}` | `createdAt`, `usedAt` (also `usedBy`, `usedByName`: not read). 100 at most; each gives 1 free delivery once (3 before 9 Nov 2026) |
| `wallets/{uid}` | `freeDeliveries` (launch packs still held), `referralCount` (friends counted at their first confirmed order, since 9 Nov 2026), `referralsJoined` (friends signed up from the link), `referralsTotal`, `launchPackAt` |
| `orders` (new) | `deliveryDiscountJmd` (a free delivery covered this much of the fee), `freeDeliveryHeld` |
| `walletTx` (new types) | `launch_pack`, `referral_reward` (+`freeDeliveries`), `free_delivery_used`, `free_delivery_returned` |

Server-only, never read by the console: `referralCodes`, `referrals`,
`launchCodeTries`. Private, never read: `orders/{id}/messages` (order chat
between a student and their runner) and `users.whatsapp`.

Fields that do NOT exist in Runner and are no longer checked (removed 14 Oct):
`payments.flagged`, `payments.needsReview`, `payments.refundFallback`.

## What changed in Runner on 14 Oct 2026

- ntfy store alerts removed: stores get pushes on their tablet login only.
  `storeAlerts/*` and the `storeAlertsAdmin` function are gone.
- WiPay removed. Card payments (Fygaro) are still not set up: every card
  attempt fails as `gateway_not_set_up`; coins are the only working payment.
- A signed Fygaro webhook that reports a failed status is held as `review`.
- A refund Fygaro did not answer logs "Card refund outcome unknown" (ERROR).
- App Check is enforced on callable functions (`APP_CHECK_ENFORCE=true`);
  Firestore and Auth are monitor-only until verified traffic stays at 98% or more.
- The 5-minute scheduler (`cancelStalePendingOrders`) runs each step
  separately, with a 300 s timeout.
- Account deletion clears `receipt.customerName` on past orders.

## What changed in Runner on 15–16 Oct 2026

- Referrals: a student's link (`{APP_URL}/?ref=CODE`). Since 28 Oct a friend
  counts at sign-up, every 5 earn 200 coins, and a phone number counts once. Chat notifications are limited to
  one per sender per order every 10 s (`chatPushes/`, server-only). Launch codes: up to 100 one-time codes,
  1 free delivery each (3 before 9 Nov 2026), made in admin and printed as QR cards
  (`{APP_URL}/?launch=CODE`, claimed automatically after sign-in).
- New functions: `myReferral`, `claimLaunchCode`, `adminCreateLaunchCodes`,
  `onOrderMessage` (order chat notifications).
- Order chat between a student and their runner while an order is open.
- Store pages: the store's two metals blended; "Your last order here" reorder.
- 16 Oct incident: the Visa on the billing account was declined (Jamaican bank
  blocking an international online charge), Google **closed the billing
  account**, and every function returned 500/503 for a few hours while
  `billingInfo.billingEnabled` still said `true`. Fixed by paying the balance.
  The control room now checks the billing account's own `open` flag and asks
  two functions whether they answer.
- The unpaid balance itself can't be read through Google's API (no "past due"
  flag until the account closes), so `BILLING_DUE` in `src/runnerOps.js`
  holds a known unpaid bill as a red item at the top until the owner presses
  "Sorted"; the daily routine includes checking the billing page. The
  16 Oct balance (US$4.10, Visa •••• 8378 declined) was still unpaid at the
  end of that day.
- Old function images (Artifact Registry `gcf-artifacts`, us-central1 and
  us-east1) are now deleted after 1 day instead of 30, so repeated deploys
  don't build up storage cost.

## What changed in Runner on 19 Oct 2026

- **1 Runner coin = J$1** (was J$100). Balances were always stored in J$
  (`wallets.balanceJmd`), so no stored amount changed; only coin counts shown.
  Card packs are 500 / 1,000 / 2,000 / 5,000 coins.
- **Top-up cards** (`functions/src/topups.ts`): printed one-time codes worth
  J$100 / 250 / 500 / 750 / 1,000, sold for cash by named sellers.
  `topupBatches/{id}` (valueJmd, count, holder, redeemedCount, redeemedJmd,
  voidedCount) and `topupCards/{code}` (admin-readable); redeeming writes
  walletTx type `topup_redeemed`. Unredeemed value is capped at J$150,000
  (`TOPUP_OUTSTANDING_MAX_JMD`). Admin page: `/topup-cards`. Cash owed by a
  seller = that batch's `redeemedJmd`.

## Runner admin pages (for "open this page" buttons)

`/dashboard` (tab "Board": metrics, "Card payments to check" with Paid / Not
paid), `/launch-codes` (make codes, Print QR cards), `/stores`, `/manage-store/{id}`, `/users` (Deactivate, Adjust Runner
coins, Adjust float), `/verify-runners` (To verify / Verified / Rejected).
Store tablet: `/counter` (Orders), `/store-kitchen`, `/store-menu`, `/store-today`.

There is no admin Orders page. Orders are found with "Find an order" on the
control room's Now tab, and confirmed orders in progress are reversed there or
under Cash & referrals. There is also no admin delete button: a person deletes
their own account (Profile → Account controls), or the developer does it. A
delivered order can't be reversed, and a held refund has no button: both are
settled by hand with Adjust Runner coins.

## How the control room reads all this (as built 14 Oct 2026)

- `electron/ops.js` reads at three speeds: every check (kept at least 1 min):
  open orders, today's orders, payments open/today, today's `walletTx` and
  `floatTx`, the website, the scheduler; every 10 min: stores, `storeFloats`,
  `dashers`, runner and store-login and admin `users`, server errors and push
  failures (Cloud Logging), last Hosting release, Cloud Functions list,
  monitoring alert policies, billing (project link **and** the billing
  account's `open` flag), Firestore backups, `shared.ts` lists, `APP_URL`,
  newest local commit, launch codes, wallets holding free deliveries, the
  custom domain (Hosting status, certificate, and a DNS lookup that its A
  record points straight at Firebase), and whether every Runner address is
  allowed in Auth's authorized domains and on the reCAPTCHA key; every hour: last 7 days of orders, sign-ups,
  App Check share (Cloud Monitoring), budgets; every 6 h: all `menuItems`.
  Every check also asks two callable functions (`claimLaunchCode`,
  `myReferral`) without signing in: 4xx means the server is up, 5xx or no
  answer means it is down. A first full check is about 90 reads; each check
  after that is a handful.
- Personal data read: runner `name` and `phone` (runner list, so the owner
  can call them) and admin `email` (admin list). Store logins' `pushToken` is
  reduced to yes/no in the main process. Student fields are never read
  (`studentId` only, never shown, to count first orders).
- Settings file: only the `APP_URL` line of `functions/.env.dormdash-71035`
  is read (a public address); every other line is ignored.
- Not connected (needs access the console doesn't have): GitHub checks and
  Dependabot updates (no GitHub sign-in), month-to-date spend (needs a
  billing export), budgets (Google's Budget API is switched off on the
  project; the screen links to switching it on).
- Kept on the Mac only (localStorage `jc_runner_local`): ticks, routines,
  "I'm handling this", "Sorted", expected admins, deletion requests, the
  alert log. Payouts are recorded in the console's own Finance.

## Speed on real phones (added 2026-10-20)
- Runner's website sends one anonymous speed report per visit to `perfReports` (Runner: `services/perf.web.ts` → `/api/perf` → `functions/src/perf.ts`). Reports are deleted after about 30 days by a Firestore TTL policy.
- `electron/ops.js` → `speed()`: last 7 days, newest 3,000, read every 6 hours (`SPEED_MS`), so it stays inside the free daily reads.
- `src/runnerOps.js` → `speed` in the result:
  - 75th-percentile figures per group (all, first or returning visit, Android, iPhone, computers, weak phones, slow connection, home-screen app, in-app browser), by page and by app version.
  - Alerts `run.speedReady` (first screen over 8 s) and `run.speedTaps` (taps over 500 ms) once there are `LIMITS.speedMin` (20) or more reports.
- `src/RunnerControl.js`: the "Speed on real phones" fold under "Is it running", coloured green, amber or red against Google's thresholds (LCP 2.5 s / 4 s, INP 200 ms / 500 ms, CLS 0.1 / 0.25; first screen 5 s / 8 s).
- Fields per report: release, page, role, firstVisit, installed, intro, os, browser, memoryGb, cores, net, saveData, lowPower, ttfb, fcp, lcp, inp, cls, ready, load, at, day. No personal data.

## Problem reports (added 2026-10-21)
- Students can report a delivered order (never arrived, items missing, wrong order, other) within 48 h. Runner stores it as `orders/{id}.problem` = { kind, note, at } (functions/src/problems.ts).
- `electron/ops.js` medium checks read orders with `problem.at` in the last 14 days (`problems`).
- `src/runnerOps.js` raises `orders.problems` (act). It resolves per order with `problem.<code>`, and excludes those orders from a runner's owed pay in `settle.runners` (`held`) until resolved.

## Launch on top-up cards, and app stores (added 2026-10-21)
- **"Before launch":**
  - The money group is now "Money: top-up cards (no card payments yet)": test one card from start to finish, make and print the batches, activate each at handover, brief the sellers, the cash routine, and card payments staying hidden.
  - "Test it like a student" adds: ordering with too few coins, adding a card on the pay screen, and reporting a problem.
- **App stores:** `STORE_STEPS` in `src/runnerOps.js` (Android: Google Play, 17 steps; iPhone: App Store, 7 steps) is drawn by `StoreSteps` in `src/RunnerControl.js` under Checklists, ticked in `local.ticks`.
  - The closed-test group has a start date (`local.closedTestStart`) and a counter (`CLOSED_TEST_DAYS` 14, `CLOSED_TEST_TESTERS` 12).
  - These are Google's rules for personal accounts as of Oct 2026. Organisation accounts (D-U-N-S) are exempt. A second, simpler app would not skip the test.

## Confirmed orders, cash and admin referrals (29 Oct 2026, Runner branch `confirmed-orders-cash-referrals`)

| Collection | Fields the control room reads |
| --- | --- |
| `orders` | `confirmedAt` (paid and final), `storeConfirmedAt`, `refundHeld` (a refund waiting for the owner), `paymentMethod` 'cash', `paymentStatus` 'cash_due' |
| `wallets` | `confirmedSpendJmd`, `cashEligibleAt`, `cashRevokedAt`, `cashRevokeReason`, `cashRefusals` |
| `cashIssues` | `orderId`, `studentId`, `storeName`, `amountJmd`, `mode`, `reporterRole`, `note`, `createdAt` |
| `adminReferralStats/{adminUid}` | `code`, `signups`, `orderingUsers`, `confirmedOrders`, `spendJmd`, `earnedJmd`, `paidJmd`, `clawbackJmd`, `reversedJmd` |
| `adminPayouts` | `adminUid`, `amountJmd`, `grossJmd`, `clawbackJmd`, `count`, `createdAt` |
| `dashers` | `cashOwedJmd` (cash a runner collected for Runner) |

Writes: only through Runner's `ownerAction` endpoint (`electron/ops.js` ownerAction): revokeCash, restoreCash, payAdminCommissions, reverseOrder, runnerCashIn (delivery cash handed in, 3 Nov 2026; sends a one-time requestId since 4 Nov so a retry is saved once), whatsappNumber, whatsappBank, botLessons. Until 3 Nov 2026 the last three were missing from the allowlist, so those buttons answered Unknown action. The Runner control room's "Cash & referrals" tab uses them. Customer names are read for the cash list only.

j-commerce.online is a venture (added once) with a Tech tab: Vercel domain settings with a Vercel token (encrypted on this Mac), and request checks from this Mac every 5 minutes while the tab is open.

## 2026-10-29
- Admin referral commission is 2.5% of confirmed orders (was 5%) + J$100 first-order bonus.
- Control room → Is it running → "Every server function": each Cloud Function's state and its errors over 24 h (Cloud Functions v2 list + Logging, read every 10 minutes). A function not ACTIVE raises "Act now".
- Control room → Money → "Money due": what Runner owes (stores' negative floats, runners' delivery shares since last recorded payout, admin commission earned and unpaid), runners holding cash (`dashers.cashOwedJmd`), cash from redeemed top-up cards per seller (`topupBatches`, all time), and unpaid cash orders.
- XP: +2 per service stamped on the daily rounds (`service_rounds`) and +5 per control-room routine ticked (new collection `control_ticks`, one doc per routine per day), counted from 2026-10-29.
- Admin runners (Runner functions/src/adminRunners.ts): `coinStock/{uid}` (balanceJmd, allocatedJmd, returnedJmd, soldJmd, cashInJmd, cashOwedJmd, lastSaleAt) read in the trust part; Money → Money due shows cash owed for coins sold and a table per admin runner, flagged when allocated ≠ sold + returned + in stock. They also appear in Admin referrals as "Name (admin runner)".
- Admin commission (from 29 Oct 2026, later the same day): 2.5% of each confirmed order's delivery or pickup fee, not the food; no first-order bonus. `adminCommissions` docs gain `basis: 'fee'` and `feeJmd`.
- WhatsApp assistant (30 Oct 2026, Runner functions/src/whatsapp.ts): `whatsappStats/{YYYY-MM-DD}` (messages, inputTokens, outputTokens, cacheReadTokens). Is it running shows this month's messages and estimated AI cost. If the bot's model changes, update the prices in runnerOps.js.

## Added 30 Oct 2026

- **Coins:** 1 coin = J$1. Orders are paid and final once a runner accepts; `paymentMethod` can be `cash`, and a cash order has no `walletTx` line.
- **Not yet a runner's order:** `storeAskedAt` set with no `storeConfirmedAt` (waiting for the store), or `slotDispatchAt` in the future (batch kitchen). Don't count these as waiting for a runner.
- **Batch kitchens:** `stores.dailyMenu`, `pickupSlots`, `autoConfirm`; `menuItems.onDate` is the Jamaica day (YYYY-MM-DD); orders carry `pickupSlot`, `pickupSlotAt`, `slotDispatchAt`.
- **WhatsApp:** orders carry `placedVia: 'whatsapp'` and `waGuest`. `whatsappStats/{day}` counts messages and tokens. `transferPayments` status: awaiting_proof, pending_review, approved, rejected, timed_out. Asking for a person is only logged ("WhatsApp customer asked for a person", last 4 digits) and pushed to admins. Limits copied in `runnerOps.js`: J$50,000 guest cash, 3,000 messages a day.
- **Coin movements added:** `runner_topup`, `transfer_topup`.
- **Store applications:** `sellerApplications` with status `new`.
- **Menu photos:** `menuItems.imageThumb` is the list copy.

## How to tab and new reads (30 Oct 2026)

- **`src/runnerGuide.js`** holds the How to tab: Start here, 49 step-by-step answers, and a map of every admin page. Every button named there must match Runner's screens. Update it the same day a screen, button or rule changes.
- **Find an order** (Now tab): `electron/ops.js` `findOrder`, through `venture:findOrder`. Code lookup queries `receipt.code`; orders without a receipt are matched from what the screen already read. Reads order fields and item names only, never a customer's name, phone or address.
- **New reads, every 10 minutes:** `stores.phone`, `storeSuggestions`, `topupBatches.needsActivation`, Firebase Rules release times, and two settings reduced to yes or no (`WA_BANK_DETAILS` filled in, `EXPO_PUBLIC_CARD_PAYMENTS` on). The values never leave `settings()`.
- **Also read:** on/off switches in `shared.ts` (`flags`), unsaved file count, and when the rules files last changed.
- **New alerts:** `run.storageAppCheck`, `run.rulesBehind`, `money.cardCap`, `money.heldBatches`, `money.heldRefunds`, `people.suggestions`.

## Added 31 Oct 2026

- **Runner `d98f76f`, live:** the app can mention WhatsApp ordering, behind `EXPO_PUBLIC_WHATSAPP_NUMBER` (`WHATSAPP_CHAT_URL` in `services/whatsappLink.ts`). Empty hides the How Runner works card and the customer row in Account controls. Changing it needs a build with `--clear`, or Metro can keep the old value. Store builds read it from expo.dev, not `.env`. The Terms now cover WhatsApp orders (`termsUpdated` 31 October 2026).
- **Error alerts:** `electron/ops.js` leaves out `cloudaudit.googleapis.com` logs, so a Google deploy quota message can't raise a payment alert. The 30 Oct alert was one of those, on `runnerSellCoins`, which then deployed. A failed update can stay `ACTIVE` on the old version, so the deploy's own output is the proof, not "Every server function".
- **Thumbnails:** dry run 31 Oct: 0 to make, 9 skipped, 0 failed. The 9 were skipped because no live menu item has a photo (no `image` or `imagePath`), so `--write` was not needed. "Skipped" in the script also covers items that already have a copy or are linked. It needs Application Default Credentials; gcloud runs with Python 3.15 through `CLOUDSDK_PYTHON`.
- **WhatsApp status:** secrets set and functions deployed. Not done: Runner's number in Meta, the per-number webhook override, templates, test conversations, the `.env` number. Secret values were never read, so they are unconfirmed.
- **Before-launch list:** added `wa-keys-own`, `wa-first-msg`, `wa-templates`, `wa-show`, `wa-show-phone` and `photo-test` (ticks itself once a menu item has a photo). Open items cost no XP.

## Costs and deploy limits (1 Nov 2026)
`src/runnerCost.js` estimates the month from Google's usage meters (`usageMonth` in `electron/ops.js`, hourly): so far, best, likely and worst, for Google and the AI. No billing export exists, so these are estimates; prices sit at the top of that file and need updating if Google or Anthropic change them. Meta's charges are not included. Alerts: likely above the budget (US$25 until a real budget is readable), a database-read spike, a function awake with no setting, and deploy limits used.
Deploy limits live in Runner's `deploy-limits.json`; `scripts/deploy-guard.mjs` refuses hosting and functions deploys past them, also through firebase.json predeploy hooks. Rules deploys are not limited. Override: `DEPLOY_OVERRIDE="what broke" npm run deploy:all`; it shows in the console. To remove the limit, raise the numbers in `deploy-limits.json`.

## WhatsApp go-live with no deploy (2 Nov 2026)
Runner's bot reads its secrets fresh (`liveSecret`), and the console sets Runner's number (`ownerAction whatsappNumber`, `publicStats/whatsapp`) and the bank account (`ownerAction whatsappBank`, `botSettings/whatsapp`; the account is never written to the owner log). `transferPayments` also has status `cancelled`. A picture sent after the 30 minutes stays `timed_out` with `proofPath`: approving makes coins and places no order. The owner's customer-help alert is limited to one per customer per 30 minutes.

## Console tasks and the parts register (2 Nov 2026)
- **"Do today" on a venture step** no longer copies it into Tasks. It sets `sentOn` on the `venture_items` move, which shows "Planned for today" there and on Home. The move still earns +10 XP when ticked. Old Tasks copies (with `moveId`) keep syncing.
- **Control-room checklist jobs** (before-launch list and app-store steps), ticked by hand, earn +5 XP once. They are saved as `control_ticks/check_<id>` with kind `check`; unticking deletes it. Ticks from before 2 Nov earn nothing. Lines that tick themselves earn nothing.
- **Launch list:** the checklist's first group holds the one deploy and one rebuild, in order (`l-*` ids). `wa-templates` was removed (no templates, decided 31 Oct). The WhatsApp lines now say keys and the number apply with no deploy.
- **What Runner runs on:** `src/runnerParts.js`, under Is it running, lists accounts, secrets (names and dates), Google API key limits and versions as checked on `CHECKED`. `ask` rows are questions for the owner; update the row and `CHECKED` when answered. Never put a key value there.

## Encrypted backups (2 Nov 2026)
`electron/backup.js` + `src/BackupPanel.js` + `src/backupDoc.js`. Home menu → Back up data opens the panel. Each backup is one HTML file in iCloud Drive → Jcommerce Backups (Documents if iCloud is off): AES-256-GCM, key from the backup password with PBKDF2-SHA256 at 600,000 rounds. The page decrypts itself with the browser's Web Crypto and shows a readable Jcommerce document (summary, every collection as a table, XP by section, Runner parts register) with "Download the raw data" and "Print or save as PDF". The raw data includes every console collection, the Runner control room's local data (`jc_runner_local`) and `PARTS`. Each backup is decrypted again from disk after saving; a failed check deletes it. A daily backup runs while the console is open (once 23 hours have passed). The password lives in the Keychain (safeStorage, `backup-key.json` in userData) and never reaches the window. Lost password = unreadable backups; changing it leaves older backups on the old password. "Email it" uses Apple Mail through AppleScript, or shows the file in Finder. No restore button yet: restoring is done from the raw JSON by the developer. The console's live data is in Firestore (Google encrypts it at rest; rules allow only the owner's account); it is not encrypted field by field.

## Launch, 10 Nov 2026: pay on delivery, the order desk, superadmin coins

- `PAY_ON_DELIVERY_FOR_ALL` (shared.ts): everyone may pay on delivery (order
  `paymentMethod: 'cash'`) up to `CASH_MAX_ORDER_JMD`, one at a time, unless
  `wallets.cashRefusals` > 0 or cash was revoked. It is temporary; the app
  says so. At the door the runner records cash, or a bank transfer to
  Runner's account (`botSettings/whatsapp.bankDetails`) with a picture
  (`deliveryProofs/{orderId}`) and/or reference. Order fields: `paidBy`
  ('cash'|'transfer'), `transferRef`, `transferCheck`. Transfers wait in
  `deliveryTransfers` (status `to_check` → `received` | `not_received`);
  admins check them in Runner admin → Bank transfers. A transfer adds
  nothing to the runner's `cashOwedJmd`; one that never arrives goes to
  `cashIssues` with `mode: 'delivery_transfer'`.
- Launch offer: `publicStats/launchOffer` `{ on, given, max: 50 }`. While on,
  the first 50 people to place a delivery get it free, once each
  (`wallets.launchOfferAt`, order `launchOfferNo`, walletTx `launch_offer`).
- New ownerAction actions: `answerOrder`, `assignOrder`, `advanceOrder`,
  `doorPaid`, `cancelOrder`, `storeOpen`, `onlyStoresOpen`, `launchOffer`,
  `giveCoins`, `allocateCoins` (no cap). The Order desk tab
  (`src/OrderDesk.js`, `electron/ops.js` desk/findUser) uses them.
- The console's own runner: `users/console_runner` + `dashers/console_runner`
  ("Runner team" to customers), made on first use by `assignOrder` with
  `runnerUid: 'console_runner'`. Never online, so never offered orders; may
  hold several at once; cash it collects is Runner's own (no `cashOwedJmd`).
  `orderMessage` sends the order chat as it. The desk reads the chat
  (`orders/{id}/messages`) only for orders it holds.

## Order desk and launch plan (11 Nov 2026)

- Launch day is Monday 16 Nov 2026 (`LAUNCH_DAY` in `src/OrderDesk.js`; the venture's launch date wins if it is later).
- The Launch card is a plan: tick the stores that open (kept on this Mac, `rc_launch_stores_<project>`; Mother's and Nardo's until chosen), a readiness list that checks itself, then one button (`onlyStoresOpen`, then `launchOffer`).
- `desk()` in `electron/ops.js` also reads: whether `botSettings/whatsapp.bankDetails` is set (only yes or no leaves that file), each store's tablet logins (`users` with role `store`: `storeId`, `pushToken`), and `publicStats/launchOffer.startedAt`.
- A store's answer clock shows on each order (10 minutes; red in the last 3). Cancelling asks for the reason in the page: the Mac app has no `window.prompt`.
- Runner's server lets the console's own runner hold several orders, and pushes a runner who is given an order from here.
- Look (11 Nov 2026): the control room is dressed as an operations office. Everything is scoped to `.rc.office` at the end of `src/RunnerControl.css` (remove that class in `RunnerControl.js` to undo it): `OfficeHead` (door plate, Jamaica clock, days to launch, status lamp), folder tabs, files with a spine, wall-board counters, order dockets with a paper stub and a step tracker (`Track` in `OrderDesk.js`), and the launch planner.
