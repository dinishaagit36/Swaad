# Business case: why Swaad works

*Written from the product / analyst point of view. Figures in the worked examples are illustrative assumptions, not measured market data.*

## 1. Problem
Nepal has a rich home-food culture (achaar, gundruk, titaura, homemade jams) but the people who make it are small, local and invisible online. Buyers outside the maker's town cannot easily find trusted homemade products, and makers lack payments, packaging standards, delivery and a way to build a reputation.

## 2. Solution: a B2B2C marketplace
```
Makers (B)  --->  Swaad (platform, B)  --->  Customers (C)
 cook, pack        quality, payment,           order, pay, review
 set prices        delivery, support, data
```
Makers are the business customers; households are the end customers. Swaad is the trust and logistics layer in between.

## 3. Revenue model and unit economics
| Stream | Rule |
|---|---|
| **Commission** | **25%** of each product line goes to Swaad, **75%** to the maker (configurable per seller; frozen on every order line). |
| **Delivery fee** | Rs. 60 Pokhara valley / Rs. 120 Gandaki / Rs. 200 rest of Nepal, **free above Rs. 1,500** (pushes basket size). Kept by Swaad to fund delivery. |

Worked example, an order of 2 x Grapes Jam (Rs. 350) + 1 x Peanut Butter (Rs. 270), delivered in Pokhara:

| | Amount |
|---|---:|
| Goods (GMV) | Rs. 970 |
| Swaad commission (25%: 175 + 68) | Rs. 243 |
| Maker payable (75%: 525 + 202) | Rs. 727 |
| Delivery fee collected | Rs. 60 |
| **Swaad gross revenue** | **Rs. 303 (31% of goods)** |

The break-even question is *delivery cost per order*. If a Pokhara delivery costs about Rs. 90 to execute, contribution is about Rs. 213 per order, which is why the free-delivery threshold and bundling insight on the dashboard matter.

## 4. Why 25%?
Food marketplaces commonly charge makers 15 to 30%. 25% leaves makers a clear majority (75%) while covering payment fees (about 1 to 2%), packaging checks, delivery subsidy, support and marketing. The rate is a *setting*, not a constant, so promotions ("0% for the first month") and tiers (lower rate for high-volume makers) are one field away.

## 5. Customer and maker value
| Customer | Maker |
|---|---|
| Trusted homemade food, maker name and registration on every product | A storefront, payments and delivery without building them |
| Choose delivery date (food is made fresh), pay with eSewa or cash | Orders arrive packed-ready; only packing is required |
| Honest reviews (only real buyers) | Reputation that grows with each review |
| Order tracking and notifications | Transparent earnings statement; paid after delivery |

## 6. Trust and risk controls built into the product
| Risk | Control in the product |
|---|---|
| Fake / unsafe sellers | Application with PAN and registration number; admin approval; suspension |
| Payment fraud / tampering | Signed eSewa messages, amount check, replay protection, expiry of unpaid orders |
| Fake reviews | Only customers with a delivered order can review |
| Maker bypassing the platform | Customer contact data is never shown to makers |
| Cash leakage | Makers are paid only after delivery, through an auditable payout record |
| Stock-outs | Stock deducted at checkout, restored on cancel; low-stock alerts |
| Data privacy | Admin cannot see passwords, photos or payout accounts |

## 7. KPIs the platform tracks (see BI_ANALYSIS.md)
GMV, Swaad revenue and take rate, orders, average order value, items per order, new vs. repeat customers, repeat rate, cancellation rate, delivery time, category and maker concentration, payment mix (eSewa vs. COD), district demand, weekday pattern, payouts due.

## 8. Go-to-market (phased)
1. **Pokhara valley**: 5 makers, delivery in one to two days; learn unit economics.
2. **Gandaki Province**: partner couriers, add festival bundles (Dashain / Tihar titaura and achaar boxes).
3. **Nepal-wide**: Kathmandu first (largest diaspora and online buyers), then courier-based national delivery.
4. **Growth levers**: gift orders (built in), repeat-purchase reminders, subscription boxes, B2B sales to cafes and restaurants (bulk spreads and sauces).

## 9. Roadmap
SMS/email notifications, Khalti and card payments, courier integration with live tracking, maker tiers and promotions, coupons, bundle builder, inventory forecasting from sales history, multi-language (Nepali) interface.

## 10. What this project demonstrates about my business thinking
- I defined the **economics first** (take rate, delivery policy, payout timing) and implemented them as data-driven rules, not hard-coded UI.
- I designed for **trust** (verification, verified reviews, privacy) because trust is the real product in a homemade-food marketplace.
- I built the **measurement layer** (BI dashboard, insights, CSV export) so decisions come from data: for example, the dashboard flags small-basket categories and over-reliance on a single maker.
