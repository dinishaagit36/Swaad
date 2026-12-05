# QA evidence

Screenshots that prove the testing in [`TEST_REPORT.md`](../TEST_REPORT.md) was actually run.
Build tested: **Swaad 3.0** · Date of runs: **2026-12-05** · Tester: Dinisha Gnyawali · Browser: Chrome

## Index

| File | What it shows | Proves | Related cases |
|---|---|---|---|
| `npm_test.png` | `npm test`, all 5 suites together | 147 tests, 0 failed | TC-001 to TC-147 |
| `npm_test_unit.png` | `npm run test:unit` | Unit tests pass (commission rounding, eSewa signatures, geography, delivery rules) | Unit group |
| `npm_test_api.png` | `npm run test:api` | API, security, business-rule and integrity tests pass | API / security / business groups |
| `postman1.png` | Postman collection run summary | 46 requests, 72 checks, 0 failed | TC-186 to TC-231 |
| `postman2.png` | Postman request with its Test Results tab | Individual checks pass (status codes, no private fields leaked) | Postman group |

## How to read the Postman evidence
- The run summary lists the six folders in order: public catalogue, access control (logged out), customer account, cart and order, role security, admin.
- "Negative" requests are expected to return error codes. A **401** or **403** shown in green means the security rule worked.
- The collection creates a new random customer on each run, so it can be repeated on a fresh database.

## Still to add (tick when done)
- [ ] `mobile-390.png`: phone-width layout (TC-243)
- [ ] `checkout-flow.png`: cart to confirmed order
- [ ] `security-401.png`: a request that is correctly refused
- [ ] Before and after pair for any bug found and fixed

## Defects
No product defects were found in this cycle. One Postman check was too strict and was corrected (see "How the runs went" in TEST_REPORT.md), so there is no before-and-after pair.

## Rules for adding evidence
1. **Name files clearly**, in lowercase with no spaces, for example `npm_test_unit`.
2. **Hide private data.** Do not show `.env`, passwords, the admin password or any personal details beyond the public contact line. Blur them if they appear.
3. **Show the date and the result** in the same screenshot where possible (terminal window or Postman summary).
4. **Keep each file small.** Crop to the relevant part and compress large images so the repository stays light.
5. **Update the table above** whenever you add a file, and link the file from the matching row in `TEST_REPORT.md`.

## Not tested (and why)
Firefox and Safari, screen readers, real eSewa sandbox payments, slow-network behaviour and an automated security scan were not run in this cycle. They are listed as residual risk in `TEST_REPORT.md`.
