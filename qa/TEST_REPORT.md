# Test report

**Run date:** 2026-12-05  **Build:** Swaad 3.0  **Node:** v22.23.5  **API tool:** Postman / Newman  **Browser:** Chrome (manual)
**Environment:** fresh in-memory database per automated suite; Postman collection against a fresh local database with an admin account set in `.env`.

## Summary
| Level | Tests | Passed | Failed |
|---|---:|---:|---:|
| Unit | 25 | 25 | 0 |
| API / functional | 27 | 27 | 0 |
| Business rules | 48 | 48 | 0 |
| Security | 30 | 30 | 0 |
| Data integrity | 17 | 17 | 0 |
| **Backend total** (`npm test`, about 4 s) | **147** | **147** | **0** |
| API tests, Postman (46 requests, 72 checks) | 46 | 46 | 0 |
| **Automated total** | **193** | **193** | **0** |
| Manual browser functional checks (`TEST_CASES.csv`, evidence in `qa/evidence/`) | 34 | record PASS/FAIL in the CSV | |
| Manual / UAT (see `UAT_CHECKLIST.md`) | 16 | record PASS/FAIL in the CSV | |

## How the runs went (honest history)
Version 3 (this run): the Postman collection was run twice in a row against a fresh database and passed both times (46/46 requests, 72/72 checks), so it is repeatable. During its development one check failed: it looked for the text `payout_account` in the admin sellers response, but the API correctly returns only the yes/no flag `payout_account_on_file`. That was a test that was too strict, not a product defect, and the check now looks for the exact field. Browser journeys are checked by hand (manual functional cases in `TEST_CASES.csv`, with screenshots in `qa/evidence/`).

Earlier development cycles: every defect found and fixed is listed in `BUG_LOG.md` (BUG-001 to BUG-010), each with a regression test or check.

## Coverage by requirement
See `TRACEABILITY.md`. Every requirement has at least one automated test; items that need a real phone, real photos, other browsers or eSewa's servers are listed as manual cases.

## Not covered / residual risk
- eSewa **sandbox and live** endpoints were not contacted (no internet in the test environment). The signed-message code path is identical to the simulator's and is fully tested; one manual case remains.
- No load or performance testing beyond functional speed.
- Browsers other than Chrome, and real devices, are manual cases.
- Browser journeys are now checked by hand, so they are not re-run automatically on every change.
- No third-party security scan has been run (manual case lists OWASP ZAP baseline).

## Release decision
All automated gates pass and there are no open Critical or High defects. **Recommended:** run `UAT_CHECKLIST.md` with your real images before publishing.
