# User acceptance checklist (run this yourself before publishing)

Tick each item after you have **seen it work**. Record the date and your browser.

## A. With your real images in `public/assets/`
- [ ] Home slideshow shows 1.jpg to 4.jpg, rotates every 5 s with a slow zoom
- [ ] Four category circles show pickles / jam / titaura / spread covers
- [ ] All 52 products show their own photo (no leaf placeholders); logo and default user photo appear
- [ ] Footer on **every** page: "© 2024 ... Dinisha Gnyawali", tiny personal-project line, tools line
- [ ] Footer on home shows **your** phone, email and location; map marker is correct (`.env` `CONTACT_*`)

## B. Customer journey (log in as Customer)
- [ ] Click a product photo: full image opens, click to zoom; ingredients, shelf life, stock, price, description visible
- [ ] Add to cart (cart badge bumps), favourite (heart), like / dislike
- [ ] Open Grapes Jam: see Aakash Sharma's review and the Swaad Team reply
- [ ] Checkout: choose Jhapa then Kaski; the earliest date and delivery fee change
- [ ] Paste a Google Maps link; pin appears. Try "Use my current location" on your phone
- [ ] Pay with eSewa (demo gateway), see **Paid**, tracker and a notification
- [ ] Cancel the payment on the gateway, then retry from the order page
- [ ] Place a cash-on-delivery order and cancel it
- [ ] Click your photo (top left): history, purchased products, cart, favourites, reviews, settings; change photo and details

## C. Seller journey (log in as Seller)
- [ ] Overview numbers and charts; Earnings shows Swaad's 25% and your 75%
- [ ] Add a product with a photo; toggle availability; change stock
- [ ] Orders to pack: Accept, then Mark packed; customer's phone/address are NOT shown
- [ ] Shop & account: business name, PAN, registration, contacts, payout account, personal details save correctly

## D. Admin journey (log in as Admin)
- [ ] Business insights: KPIs, insights text, charts; switch 7/30/90 days; export CSV
- [ ] Orders: try dispatching before makers pack (blocked), then after (allowed); deliver; see maker earnings become available
- [ ] Payouts: settle a maker; reference appears; maker gets a notification
- [ ] Sellers: approve a new application; edit business details; no payout account visible
- [ ] Users: edit a customer; no password, no photo upload, no payout account anywhere
- [ ] Testimonials: add one dated 2020; try 2019 (refused); edit its date

## E. Devices and browsers
- [ ] Phone (portrait) home, shop, checkout
- [ ] Chrome, Edge, Firefox, Safari
- [ ] Keyboard-only purchase works; Esc closes the product window

## F. Real eSewa sandbox (optional but impressive)
- [ ] `PAYMENT_MODE=sandbox`, `BASE_URL=<your public URL>`; pay with test ID `9806800001`, password `Nepal@123`, MPIN `1122` (token `123456`)
