# Run it, push it, publish a live demo

## 1. Run on your computer
1. Install **Node.js 22.13 or newer** from nodejs.org. Check with `node -v`.
2. Unzip the project, open a terminal in the folder.
3. Copy **all your images** into `public/assets/` (see `public/assets/README.md`).
4. Create your settings file: `cp .env.example .env` (Windows: `copy .env.example .env`). Edit `CONTACT_PHONE`, `CONTACT_EMAIL`, `CONTACT_ADDRESS` and the map coordinates.
5. Start with demo data: `npm run demo` (works on Windows, Mac and Linux; or keep `DEMO_MODE=1` in `.env` and run `npm start`).
6. Open http://localhost:3000 and click the Admin / Seller / Customer demo buttons on the login page.
7. Run the tests: `npm test` (expects all 147 to pass).

To start from a clean database at any time: `npm run db:reset`.

## 2. Push to GitHub
```bash
git init
git add .
git commit -m "Swaad: B2B2C marketplace with eSewa, seller/admin dashboards, BI and QA suite"
git branch -M main
# create an empty repository named "swaad" on github.com first, then:
git remote add origin https://github.com/<your-username>/swaad.git
git push -u origin main
```
`.gitignore` already keeps your `.env`, databases and uploads out of the repository. **Do not commit `.env`.** Your `public/assets` images *are* committed so the live demo has them. Keep the images under about 1 MB each if possible.

GitHub Actions (`.github/workflows/ci.yml`) will run all tests on every push, and the green check mark on your repo is a nice signal for recruiters.

## 3. Publish a live demo (free): Render
GitHub Pages cannot run this project because it has a backend and a database, so use a Node host.

1. Create an account at https://render.com and connect GitHub.
2. **New > Blueprint**, pick your `swaad` repository. Render reads `render.yaml` and builds the Docker image.
3. When it is live you get a URL such as `https://swaad.onrender.com`. In the service's **Environment** tab add `BASE_URL` = that URL (needed for payment return links), plus your `CONTACT_PHONE` and `CONTACT_EMAIL`. Render generated an `ADMIN_PASSWORD` for you: copy it from the same tab.
4. The site runs with `DEMO_MODE=1`, so visitors get one-click logins and a populated dashboard.

Notes: the free plan sleeps after inactivity (first load takes about 30 s) and its disk is erased on restart. That is acceptable because demo data is re-created on every start. Other hosts that work the same way: Railway, Fly.io, any VPS with Docker or Node 22.

### Without Docker (Render "Node" runtime)
Create a Web Service, runtime Node, build command *(empty)*, start command `node server/index.js`, and set the same environment variables. Make sure the Node version is 22 (add env var `NODE_VERSION=22`).

## 4. Use eSewa's real test environment
In `.env` (or your host's environment):
```
PAYMENT_MODE=sandbox
BASE_URL=https://your-public-url        # eSewa must be able to redirect the customer back to you
```
Pay with test eSewa ID `9806800001`, password `Nepal@123`, MPIN `1122` (OTP token `123456`). For production use `PAYMENT_MODE=live` with your own merchant `ESEWA_PRODUCT_CODE` and `ESEWA_SECRET`. Locally (`localhost`) the sandbox can still work because your browser, not eSewa's server, follows the redirect.

## 5. Before you call it final
- [ ] Complete `qa/UAT_CHECKLIST.md`
- [ ] Replace `admin123` (set `ADMIN_PASSWORD`)
- [ ] Add 2 or 3 screenshots and a short screen-recording GIF to the README (take them with your real photos)
- [ ] Add the live URL and the demo logins to the top of your README and to your portfolio page

## Troubleshooting
| Problem | Fix |
|---|---|
| `Cannot find module 'node:sqlite'` | Your Node is older than 22.13. Install a newer version. |
| Images show a green leaf | The file is missing or named differently in `public/assets/`; check spelling (case does not matter). |
| "Old database detected" message | Expected after upgrading: the old file was backed up and a fresh v2 database was created. |
| eSewa returns to a wrong address | Set `BASE_URL` to your public https URL. |
| Port 3000 in use | Set `PORT=3001` in `.env`. |
