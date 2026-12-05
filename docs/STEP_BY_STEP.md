# Step-by-step: from unzip to live portfolio demo

Follow the phases **in order**. Each phase ends with a **gate**: do not move on until it is true. Commands are shown for Windows PowerShell; on Mac/Linux they are the same unless a note says otherwise.

---

## Phase 0: Install the tools (once)
| Tool | Why | Check |
|---|---|---|
| **Node.js 22.13 or newer** (nodejs.org, LTS or Current) | runs the project | `node -v` |
| **Git** (git-scm.com) | push to GitHub | `git --version` |
| **VS Code** | edit files | |
| *Optional:* **Postman** (or just use `curl.exe`) | API testing | |
| *Optional:* **DB Browser for SQLite** | look inside the database visually | |

**Gate:** `node -v` shows v22.13 or higher.

---

## Phase 1: Unzip and first run (10 min)
1. Unzip `swaad-v2.zip`. Open the `swaad2` folder in VS Code, then **Terminal > New Terminal**.
2. Copy **all your images** into `public/assets/` (same names as in your original assets folder: `1.jpg`...`4.jpg`, `pickles.jpg`, `jam.jpg`, `titaura.jpg`, `spread.jpg`, `Logo.jpg`, `user.jpg`, and every product image).
3. Create your settings file:
   ```powershell
   copy .env.example .env
   ```
   Open `.env` and set `CONTACT_PHONE`, `CONTACT_EMAIL`, `CONTACT_ADDRESS` (and `CONTACT_LAT` / `CONTACT_LNG` for the map marker; get coordinates from a Google Maps pin).
4. Start with demo data:
   ```powershell
   npm run demo
   ```
   You should see `Swaad is running -> http://localhost:3000 (payments: simulator, demo mode)`.
5. Open http://localhost:3000.

**Gate:** home page loads, slideshow shows **your** photos, the login page shows Admin / Seller / Customer demo buttons.
*(To start over with a clean demo database at any time: stop the server with Ctrl+C, run `npm run db:reset`, then `npm run demo`.)*

---

## Phase 2: Ten-minute smoke test (by hand)
Do this once to see the product the way a recruiter will.
1. **Customer** button: open a product (photo, info, reviews), add to cart, favourite it.
2. Open **Cart**, fill the delivery form, pay with **eSewa** on the demo gateway, check the order tracker and the bell.
3. Log out. **Seller** button: *Orders to pack*, Accept then Mark packed.
4. Log out. **Admin** button: *Orders* > open that order > advance status to Delivered. Then *Payouts* > settle. Then *Business insights*.

**Gate:** you completed one order from purchase to payout with no error message.

---

## Phase 3: Automated backend tests (2 min)
```powershell
npm test
```
Expected: `# tests 147`, `# pass 147`, `# fail 0` (about 5 seconds).
Run one suite on its own when you want to focus:
```powershell
node --test test/security.test.js
node --test test/business.test.js
```
**Gate:** 147/147 pass. If anything fails, read the failing test name, it describes the rule; fix before continuing and log it in `qa/BUG_LOG.md` (see Phase 9).

---

## Phase 4: API testing (manual, with curl or Postman)
Start the server (`npm run demo`) in one terminal and use a **second** terminal. Use `curl.exe` in PowerShell (plain `curl` is an alias there).

**4.1 Log in and keep the cookie**
```powershell
curl.exe -s -c cookies.txt -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d "{\"phone\":\"9800000000\",\"password\":\"admin123\"}"
```
**4.2 Call a protected endpoint with that cookie**
```powershell
curl.exe -s -b cookies.txt "http://localhost:3000/api/admin/bi?days=7"
```
**4.3 Must-test checklist** (expected result in brackets). Replace the cookie file to switch roles (log in as seller `9811111102`/`seller123`, customer `9822222201`/`customer123`).

| # | Call | Expected |
|---|---|---|
| 1 | `GET /api/products` (no login) | 200, 52+ products |
| 2 | `GET /api/admin/bi` with **no** cookie | 401 |
| 3 | `GET /api/admin/bi` with the **customer** cookie | 403 |
| 4 | `POST /api/auth/login` with a wrong password | 401, same message as unknown phone |
| 5 | Login 9 times with a wrong password | 429 (rate limit) |
| 6 | `POST /api/cart` with `qty` 999 or a negative number | 400 / capped, never a crash |
| 7 | `POST /api/orders` with `delivery_date` in the past, or `district` "Atlantis", or `ward` 99 | 400 with a clear message |
| 8 | `POST /api/orders` as **seller** or **admin** | 403 |
| 9 | Customer A opens customer B's order `GET /api/orders/<id>` | 404 |
| 10 | `POST /api/auth/login` with body `phone=1` and header `Content-Type: application/x-www-form-urlencoded` | 415 (CSRF guard) |
| 11 | `GET /api/products?q=' OR 1=1 --` | 200 with 0 products (no SQL error) |
| 12 | Admin `GET /api/admin/sellers` | no `payout_account` field in the JSON |
| 13 | Admin `GET /api/admin/users` | no `password` / `password_hash` anywhere |
| 14 | Seller `GET /api/seller/orders` | no customer phone or address |
| 15 | Customer `GET /api/orders/<id>` | no `commission_total` / `seller_amount` fields |

**Postman:** create an environment with `base = http://localhost:3000`, send the login request once (Postman keeps the cookie automatically), then add one request per row above and save them as a collection `Swaad API`. Export the collection into `qa/postman/` and commit it, recruiters like seeing it.
The complete endpoint list is in `docs/API.md`.

**Gate:** all 15 rows behave as expected. Record each as Pass/Fail (Phase 9).

---

## Phase 5: Database testing
No SQLite tool needed, the project has a safe read-only helper:
```powershell
npm run db:query -- "SELECT status, COUNT(*) n FROM orders GROUP BY status"
```
(Only a single SELECT / PRAGMA is allowed, so you cannot damage data.) To browse visually, open `data/swaad.db` in **DB Browser for SQLite** (close it before running the server again if it locks the file).

**5.1 Money must reconcile: every one of these must return `0`**
```powershell
npm run db:query -- "SELECT COUNT(*) bad FROM orders WHERE total <> subtotal + delivery_fee"
npm run db:query -- "SELECT COUNT(*) bad FROM order_items WHERE commission_amount + seller_amount <> line_total"
npm run db:query -- "SELECT COUNT(*) bad FROM order_items WHERE commission_rate = 0.25 AND commission_amount <> ROUND(line_total*0.25)"
npm run db:query -- "SELECT COUNT(*) bad FROM orders o WHERE subtotal <> (SELECT SUM(line_total) FROM order_items WHERE order_id=o.id)"
```
**5.2 Business rules**
```powershell
npm run db:query -- "SELECT COUNT(*) bad FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.payout_id IS NOT NULL AND o.status<>'delivered'"
npm run db:query -- "SELECT COUNT(*) bad FROM sellers WHERE pan_no NOT GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'"
npm run db:query -- "SELECT COUNT(*) bad FROM testimonials WHERE given_on < '2020-01-01'"
npm run db:query -- "SELECT COUNT(*) bad FROM users WHERE password_hash NOT LIKE '%:%'"
```
**5.3 Look at what your own test order did** (after Phase 2)
```powershell
npm run db:query -- "SELECT id,status,payment_method,payment_status,subtotal,delivery_fee,total,commission_total,seller_total FROM orders ORDER BY id DESC LIMIT 3"
npm run db:query -- "SELECT order_id,name,line_total,commission_amount,seller_amount,fulfil_status FROM order_items ORDER BY id DESC LIMIT 6"
npm run db:query -- "SELECT order_id,provider,status,amount FROM payments ORDER BY id DESC LIMIT 3"
npm run db:query -- "SELECT stock FROM products WHERE name='Grapes Jam'"
```
Check by hand: stock dropped by the quantity you bought; commission is 25% of each line; a cancelled order restores stock.
Run these again against a **real database of your own**: `npm run db:reset`, start **without** `--demo` (`npm start` with `DEMO_MODE` empty in `.env`), place two orders yourself, and repeat 5.1 to 5.3. This proves integrity on live-created data, not only seeded data.

**Gate:** every "bad" count is `0` and your hand check matches.

---

## Phase 6: Payment testing
### 6.1 Demo gateway (default, offline)
`.env`: `PAYMENT_MODE=simulator`. Test these cases (each one is a test case in `qa/TEST_CASES.csv`):
| Case | How | Expected |
|---|---|---|
| Success | order with eSewa > **Pay** | Order shows Paid; bell shows "Payment received"; seller and admin got "New order" |
| Cancel | order with eSewa > **Cancel** on gateway | Order stays *Awaiting payment*; **Pay now** button works and creates a fresh transaction |
| Cash on delivery | choose COD | Order placed; becomes Paid only when admin marks Delivered |
| Tampering | on the gateway page press F12, change the hidden `total_amount` to `1`, press Pay | Error `Invalid payment request signature`, order unchanged |
| Replay | after a successful payment copy the `.../payment/esewa/success?data=...` URL from history and open it again | No second payment (check `SELECT COUNT(*) FROM payments WHERE status='success'` for that order = 1) |
| Expiry | `UNPAID_ORDER_MINUTES=1` in `.env`, restart, order with eSewa, wait 2 min | Order auto-cancelled, stock back |
| Refund | cancel a **paid** order | Payment status `refunded`, customer notified |

### 6.2 eSewa real test environment (needs internet)
1. `.env`: `PAYMENT_MODE=sandbox` and `BASE_URL=http://localhost:3000` (for local testing your browser follows the redirect, so localhost works). Restart.
2. Place an order with eSewa; you land on eSewa's test page.
3. Log in with test eSewa ID `9806800001`, password `Nepal@123`, MPIN `1122` (OTP token `123456`).
4. Expect the redirect back to your order page showing **Paid**.
5. If eSewa shows an error page, note its message in `qa/BUG_LOG.md`. Typical causes: wrong `BASE_URL`, or eSewa changed a detail of its test environment. The signing code is in `server/services/esewa.js`.

This step has **not** been run against eSewa's servers in the delivered project, so please record your result honestly in `qa/TEST_REPORT.md` (Phase 9).

**Gate:** all 6.1 cases pass. 6.2 passes, or you have recorded exactly what happened.

---

## Phase 7: Postman collection run and browser checks
The API tests live in `qa/postman/Swaad.postman_collection.json`. Follow `qa/POSTMAN_GUIDE.md` to import it, set the admin variables and run it (46 requests, 72 checks). Then walk through the site in the browser and record PASS or FAIL for the manual rows in `qa/TEST_CASES.csv`. Save screenshots in `qa/evidence/`.

**Gate:** Postman shows 0 failed, and every manual row is marked PASS or FAIL.

---

## Phase 8: Manual acceptance (UAT) with your real content
Open `qa/UAT_CHECKLIST.md` and tick every box while looking at the real site.
Extras worth doing:
- **Other browsers:** Edge, Firefox (and Safari if you have a Mac or iPhone).
- **Phone:** with the PC and phone on the same Wi-Fi, open `http://<your-PC-IP>:3000` on the phone (find the IP with `ipconfig`). Test layout and the whole purchase.
- **GPS pin:** phones only allow location on **https** (or localhost), so test "Use my current location" later on the live https demo (Phase 12), not on the Wi-Fi address.
- **Keyboard only:** Tab/Enter/Esc through a purchase.
- **Slow network:** Chrome DevTools > Network > Slow 3G.
- **Read every page for typos and your branding** (name, "Since 2020", footer wording).

**Gate:** UAT checklist complete; any problem found is fixed or logged.

---

## Phase 9: Update the QA documents (so they show *your* real results)
Update the files in `qa/` honestly: **only mark Pass what you actually ran.**

1. **`qa/TEST_CASES.csv`** (open in Excel): for every manual row set **Result** to `PASS` or `FAIL` and **Last run** to today's date. Add new rows for tests you invented (continue the ID numbers, e.g. `TC-186`). Re-run `npm test` / E2E and update the automated rows' dates if you re-ran them.
2. **`qa/BUG_LOG.md`**: add one row per defect you find. Template:
   ```
   | BUG-011 | High | Manual UAT | One sentence: what went wrong | Why it happened | How you fixed it | Test that now guards it |
   ```
   Severity: **Critical** money/security/data loss, **High** main flow broken, **Medium** wrong behaviour with a workaround, **Low** cosmetic. For each bug, add or extend an automated test so it can never return, then re-run `npm test`.
3. **`qa/TEST_REPORT.md`**: update the date, Node version, the counts per level (copy from the terminal output), the manual results, and the "Not covered" section (for example, change the eSewa sandbox line to what really happened).
4. **`qa/TRACEABILITY.md`**: update the manual column counts if you added or ran cases.
5. **`qa/postman/`** (optional): your exported Postman collection from Phase 4.
6. **Screenshots**: save 4 to 6 images in `docs/screenshots/` (home, product pop-up, delivery form, order tracker, seller dashboard, admin BI) and link them from the README.
7. Update `docs/BUSINESS_CASE.md` if you decided to change the commission, delivery fees or free-delivery threshold (they are the `COMMISSION_RATE`, `FEE_*` and `FREE_DELIVERY_ABOVE` settings in `.env`).
8. Add a line to `CHANGELOG.md` for anything you changed.

**Gate:** no open Critical or High bug; every document matches what really happened.

---

## Phase 10: Pre-push hardening
- [ ] `.env` is **not** tracked: `git status` must not list it (it is in `.gitignore`)
- [ ] `ADMIN_PASSWORD` is changed from `admin123` (in your host's settings for the live site)
- [ ] Contact details are your real ones
- [ ] No secrets anywhere: search the project for passwords or keys you may have pasted
- [ ] Images are web-sized (ideally under 1 MB each; GitHub rejects files over 100 MB)
- [ ] README top section has your name, the live link (placeholder for now) and the demo logins
- [ ] `npm test` is 147/147 on the final code

---

## Phase 11: Push to GitHub
1. On github.com create a **new empty repository** named `swaad` (no README, no .gitignore).
2. In the project folder:
   ```powershell
   git init
   git add .
   git status                 # check: no .env, no .db files, images are included
   git commit -m "Swaad: B2B2C marketplace with eSewa, seller/admin dashboards, BI and QA suite"
   git branch -M main
   git remote add origin https://github.com/<your-username>/swaad.git
   git push -u origin main
   ```
3. Open the **Actions** tab. The `CI` workflow runs `npm test`. **A green check** means it works on a clean machine.
   - If the job fails only on something environment-related, open the run, read the log, fix, push again.
4. Repository settings: add a description (the one-liner), website (live URL later) and topics: `nodejs`, `sqlite`, `ecommerce`, `marketplace`, `esewa`, `nepal`, `qa`, `business-intelligence`.

**Gate:** repository visible, CI green.

---

## Phase 12: Live demo on Render (free)
1. Sign up at render.com with GitHub.
2. **New > Blueprint**, select the `swaad` repository. Render reads `render.yaml` and builds the Docker image (first build takes a few minutes).
3. When it is live you get `https://swaad-xxxx.onrender.com`. Open **Environment** and add/check:
   - `BASE_URL` = that exact https URL
   - `CONTACT_PHONE`, `CONTACT_EMAIL`, `CONTACT_ADDRESS`
   - `ADMIN_PASSWORD` was generated by Render; copy it
   - optional: `PAYMENT_MODE=sandbox` to use eSewa's real test environment on the live site
   Save; Render redeploys.
4. **Post-deploy smoke test on the live URL** (repeat Phase 2). Also:
   - GPS pin on your phone (now https, so it works)
   - an eSewa payment (demo gateway or sandbox)
   - a page refresh on every page, images all load
   - `https://<your-url>/api/config` returns JSON
5. Remember: the free plan **sleeps** after inactivity (first load about 30 seconds) and its disk resets on restart, which re-creates the demo data. Open the link yourself shortly before sending it to a recruiter.
6. Optional: run the Postman collection against the live site by changing `baseUrl` to your live URL (it adds a test order to the live demo, so reset by redeploying afterwards).

**Gate:** live URL passes the smoke test; GPS and payment checked.

---

## Phase 13: Update your portfolio
1. **README.md** (top): live link, the three demo logins, one-line pitch, 3 to 6 screenshots, an animated GIF of the purchase flow (record with ScreenToGif or the Windows Game Bar).
2. **Portfolio page / site:** project card with the one-liner, tags (Node.js, SQLite, REST API, eSewa, QA, Postman, BI), buttons *Live demo* and *GitHub*, and links to `docs/BUSINESS_CASE.md` and `qa/BUG_LOG.md`.
3. **Résumé and LinkedIn:** use the bullets in `docs/HOW_TO_PRESENT.md`. Make sure every number is still true after your changes (tests count, routes count).
4. **Say clearly what is simulated** (payout transfers) and what you tested for real. Update the "Honest limitations" in the README with your eSewa sandbox result.
5. **Rehearse the 5-minute demo script** in `docs/HOW_TO_PRESENT.md`.
6. Pin the repository on your GitHub profile.

**Final gate (done checklist):**
- [ ] 147/147 backend tests pass, Postman run shows 0 failed, manual checks recorded, UAT complete
- [ ] QA documents show your real results and bug log
- [ ] CI is green on GitHub
- [ ] Live demo works from your phone, on a network that is not yours
- [ ] Portfolio, README and résumé all point to the live link and say the same true things

---

## Troubleshooting
| Problem | Fix |
|---|---|
| `Cannot find module 'node:sqlite'` | Node older than 22.13: install a newer Node |
| `npm run demo` seems to do nothing | Check you are inside the `swaad2` folder (`dir` shows `package.json`) |
| Port 3000 in use | add `PORT=3001` to `.env` and use that port |
| Images show a green leaf | file missing or misspelt in `public/assets/` (case does not matter) |
| Postman admin folder fails with 401 | `adminPhone` / `adminPassword` variables must match `.env` |
| Login says too many attempts | wait 10 minutes or restart the server |
| eSewa sandbox error / wrong return address | set `BASE_URL` to the exact address in your browser bar |
| Render site is slow on first open | free plan was asleep; wait about 30 seconds |
| Changed code, nothing changes | stop and restart the server (or use `npm run dev` for auto-restart) |
