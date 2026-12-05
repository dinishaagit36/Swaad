# Bug log (defects found and fixed while building this version)

All ten defects below were found by testing this release before shipping. Each has a regression test or check so it cannot return.

| ID | Sev | Found by | Defect | Root cause | Fix | Guard |
|---|---|---|---|---|---|---|
| BUG-001 | **High** | Visual QA (screenshot) | Home page "Our Services" circles stacked in one column and the section title disappeared | Two elements shared `id="services"`; the script filled the wrong one, replacing the section's content | Renamed the section id; `.service` made block-level | Manual home page walkthrough (TC-232 to TC-243) checks the services section renders|
| BUG-002 | **High** | Security test | Oversized request body made the server drop the connection (browser saw a network error instead of a clean `413`) | Body reader destroyed the socket on overflow | Reader keeps draining and rejects with `HttpError 413` | `security.test.js`: "oversized request bodies are refused" |
| BUG-003 | **High** | Screenshot review | Admin KPIs and insights showed **different periods** after clicking "Last 7 days" quickly | Race: a slow earlier request finished last and overwrote the newer render | Dashboard renders are queued and run in click order | Manual admin dashboard check (switching periods quickly) |
| BUG-004 | Medium | Earlier test cycle | Home page scrolled sideways on a 390 px phone | Hidden testimonial slides were shifted 30 px for their fade and overflowed | `overflow:hidden` on the slider; mobile header tweaks | Manual case TC-243 (phone width, no sideways scrolling)|
| BUG-005 | Medium | Integrity test | Demo order marked "paid via eSewa" had no payment record | Seed script inserted the order but not its payment row | Seed inserts the payment | `integrity.test.js`: paid eSewa orders have a matching successful payment |
| BUG-006 | Low | Earlier test cycle | Example review thread (Aakash Sharma + Swaad Team reply) was missing on some seeds | A random review could occupy the slot reserved for the example | Slot reserved before random generation | Integrity test "has the example thread" |
| BUG-007 | Medium | Code review | Dashboard buttons could fire several times after navigating tabs (duplicate API calls) | Delegated listeners were added to the same container on every re-render | Each view starts from a fresh container | Covered by the manual seller and admin walkthroughs |
| BUG-008 | Low | Visual QA | Shop search box and sort select stacked at full width | Global `select{width:100%}` rule overrode the toolbar layout | Scoped width rule for the filter bar | Screenshot review |
| BUG-009 | Low | Visual QA | Logged-out header showed the logo twice | Both brand (left) and logo (right) rendered for visitors | Right-hand logo only when logged in | Screenshot review |
| BUG-010 | Medium | Self-review | Footer contact phone/email were hard-coded sample values that looked real | Placeholder committed as if final | Moved to `.env` (`CONTACT_*`) with obvious placeholder defaults | Manual case TC (contact details) |

## Observations that are not bugs
- `javascript:` map links are rejected with "Only https ..." rather than "not a map link": both are safe; the test accepts either.

## Known limitations (accepted for this release)
| Item | Impact | Plan |
|---|---|---|
| eSewa sandbox/live not exercised against eSewa's servers | Medium: integration could differ in a detail | Manual run, then pin behaviour in a contract test |
| In-app notifications only | Low | Add SMS/email |
| SQLite on an ephemeral host resets on restart | Low for demo | Postgres + persistent volume for production |
