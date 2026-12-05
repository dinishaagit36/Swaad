# Postman guide (API testing)

Collection file: `qa/postman/Swaad.postman_collection.json` (46 requests, 72 checks, 6 folders).

## 1. Start the app
```
npm start
```
Use a fresh database so results are predictable (`npm run db:reset` first if you have test data you do not need). The site runs at `http://localhost:3000`.

## 2. Import the collection
1. Open Postman and click **Import**.
2. Drag in `qa/postman/Swaad.postman_collection.json`.
3. Open the collection, then the **Variables** tab.

## 3. Set the variables
| Variable | Value |
|---|---|
| `baseUrl` | `http://localhost:3000` (change if you use another port) |
| `adminPhone` | the `ADMIN_PHONE` from your `.env` |
| `adminPassword` | the `ADMIN_PASSWORD` from your `.env` |

Click **Save**. The other variables (`productId`, `orderId`, `custPhone`, `deliveryDate`) fill themselves in.

## 4. Run everything
1. Right-click the collection, choose **Run collection**.
2. Keep the folders in their order (they depend on each other) and click **Run**.
3. Expected result: **46 requests, 0 failed**, 72 passing checks. Take a screenshot of the summary for `qa/evidence/`.

Run it twice. It creates a new random customer each time, so it passes again.

## 5. What each folder proves
| Folder | What it checks |
|---|---|
| 1. Public catalogue | Products, search, category and veg filters, 404 for unknown product, SQL-injection text matches nothing, no private fields |
| 2. Access control while logged out | Cart, orders, admin and seller areas answer 401; non-JSON POST is refused (415) |
| 3. Customer account | Register, duplicate and bad phone refused, wrong password 401, login, profile without password hash |
| 4. Customer cart and order | Add to cart, bad product 404, quantity limits, favourites, place a cash-on-delivery order, invalid phone refused, cancel |
| 5. Role security | A customer gets 403 on admin and seller actions |
| 6. Admin | Admin login, BI data, users without password hashes, sellers without account numbers, orders, CSV export, audit log |

## 6. Run from the command line (optional)
```
npm install -g newman
newman run qa/postman/Swaad.postman_collection.json --env-var adminPassword=YOUR_ADMIN_PASSWORD
```

## 7. If a request fails
- `ECONNREFUSED`: the app is not running.
- Admin folder fails with 401: `adminPhone` or `adminPassword` does not match `.env`.
- Several 429 errors: too many login attempts in 10 minutes. Wait, or restart the app.
- A check fails: open the request's **Test Results** tab and read the message. If the app is right and the check is wrong, fix the check; if the app is wrong, add it to `BUG_LOG.md`.
