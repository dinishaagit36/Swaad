# Test plan: Swaad

**Product:** Swaad B2B2C marketplace  **Version:** 2.0  **Author:** Dinisha Gnyawali

## 1. Objectives
Show that the platform handles money, stock, permissions and personal data **correctly and safely**, and that the main journeys work in a real browser (checked by hand). Highest risk first: anything involving payments, commission, payouts, roles and privacy.

## 2. Scope
| In scope | Out of scope (for this release) |
|---|---|
| Customer, seller and admin journeys; REST API; eSewa signing/verification (simulator); data integrity; security basics; responsive and accessibility basics | Load testing beyond a single node; real eSewa production traffic; native mobile apps; third-party penetration test |

## 3. Approach (test pyramid)
| Level | Tool | Count | Purpose |
|---|---|---:|---|
| Unit | `node:test` | 25 | Pure rules: commission, signatures, geography, map parser, upload validation |
| API / functional | `node:test` + real HTTP server | 27 | Every endpoint contract, validation messages, delivery form rules |
| Business rules | `node:test` | 48 | End-to-end money flows: split, packing, payouts, eSewa lifecycle, reviews, privacy, BI |
| Security | `node:test` | 30 | Role matrix, IDOR, injection, path traversal, uploads, CSRF guard, headers, rate limit |
| Data integrity | `node:test` | 17 | SQL invariants over the whole dataset |
| API testing | Postman + Newman | 46 requests, 72 checks | Public catalogue, login and access control, cart and order flow, role security, admin data and privacy, injection attempt |
| Functional (manual, browser) | Browser walkthrough | 34 | Real user journeys, responsive layout, light/dark theme, images, footer and map |
| Manual / UAT | checklist | 16 | Real photos, real devices, eSewa sandbox, browsers, screen reader |

Every automated suite boots the real server on a random port with a throw-away in-memory database, so tests are isolated, fast (about 10 s for 147 tests) and repeatable.

## 4. Test design techniques used
Equivalence classes and boundary values (ward 1 to 35, 9-digit PAN, 2 MB images, delivery window edges), state-transition testing (order and payment states), decision tables (who may reply to a review; who may see which fields), negative and abuse testing (tampered signatures and amounts, replayed callbacks, forged cookies, SQL/HTML/CSV injection), invariants / property-style checks (commission + seller = line total for many amounts), risk-based prioritisation, exploratory sessions.

## 5. Environments
Node.js 22, in-memory SQLite for automated tests; Postman collection run against a fresh local database (`npm start`); browser checks at desktop width and phone width (390 px) in Chrome.

## 6. Entry and exit criteria
**Entry:** build starts, `npm test` runs. **Exit:** 100% of automated tests pass; no open Critical/High bug; manual checklist executed and recorded; requirements traceability complete.

## 7. Defect management
Defects are logged in `BUG_LOG.md` with severity (Critical = money/security/data loss, High = broken main flow, Medium = wrong behaviour with workaround, Low = cosmetic), how it was found, root cause and the regression test that now guards it.

## 8. Reporting
`TEST_REPORT.md` (results per run), `TEST_CASES.csv` (register, 185 cases), `TRACEABILITY.md` (requirement to test mapping). CI (`.github/workflows/ci.yml`) runs everything on each push.

## 9. Risks and mitigations
| Risk | Mitigation |
|---|---|
| eSewa sandbox cannot be reached from CI | Gateway simulator uses the same signed-message code; sandbox run is a manual case (TC listed in the register) |
| Demo data hides real-world messiness | Integrity tests check the invariants, not specific numbers |
| Visual regressions | Screenshots taken during the manual walkthrough and stored in `qa/evidence/` |
