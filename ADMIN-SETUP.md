# Setting up your admin dashboard and chat assistants

You do this **once**. It takes about 20 minutes and costs nothing except your Grandpa AI credit.
After that you manage the store from **etherealcurves.com/admin**, with no coding.

## How it fits together

- **Website** (GitHub Pages, as now): what customers see.
- **Store backend** (a free Cloudflare Worker): signs you in, saves product changes to this
  GitHub repository, keeps orders and payment screenshots private, and talks to Grandpa AI.
- **Grandpa AI**: powers the customer chat and your admin assistant.

When you save a product, the backend saves it to GitHub and the website updates in 1 to 2 minutes.

---

## Step 1: Create a free Cloudflare account

1. Go to **dash.cloudflare.com** and sign up (no card needed).
2. In the left menu, open **Workers & Pages** once. If asked, choose a free `workers.dev`
   subdomain (for example `etherealcurves`).
3. *(Optional)* Copy your **Account ID** (in the address bar: `dash.cloudflare.com/<ACCOUNT ID>/...`).
   The deploy finds it by itself, so you only need it if the deploy asks for it.

## Step 2: Create a Cloudflare API token

1. Go to **My Profile → API Tokens → Create Token**.
2. Choose the template **"Edit Cloudflare Workers"**.
3. Under *Account Resources* pick your account. Under *Zone Resources* you can choose
   "All zones" (it is not used).
4. Make sure the permissions include **Workers Scripts: Edit** and **Workers KV Storage: Edit**
   (the template includes both).
5. Create it and copy the token. You only see it once.

## Step 3: Create a GitHub token so the backend can update products

1. On GitHub go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens
   → Generate new token**.
2. Name: `Ethereal Curves store`. Expiration: 1 year (set a reminder to renew it).
3. **Repository access → Only select repositories →** `tolbertinnovation-debug/Ethereal-Curves`.
4. **Repository permissions → Contents → Read and write.** Nothing else is needed.
5. Generate and copy the token.

## Step 4: Add the secrets to this repository

On GitHub open this repository, then **Settings → Secrets and variables → Actions →
New repository secret**. Add each of these:

| Name | What to paste |
|---|---|
| `CLOUDFLARE_API_TOKEN` | The token from step 2 |
| `CLOUDFLARE_ACCOUNT_ID` | *(Optional)* The Account ID from step 1 |
| `ADMIN_PASSWORD` | A new password for the dashboard, **at least 10 characters**. Don't reuse another password. |
| `STORE_GITHUB_TOKEN` | The token from step 3 |
| `GRANDPA_API_KEY` | Your Grandpa AI key (starts with `gpa_`) from libgrandpaai.com |
| `ADMIN_TOKEN_SECRET` | *(Optional)* any long random text. Changing it later signs everyone out. |

Secrets stay hidden: nobody, including you, can read them back from GitHub.

## Step 5: Deploy the backend

1. Open the **Actions** tab of this repository.
2. Choose **Deploy store backend → Run workflow** (branch `main`).
3. When it finishes (about 1 minute), open the run. The summary shows your
   **backend address**, something like `https://ethereal-curves-api.<your-subdomain>.workers.dev`.

If it fails, the red step says what is missing (usually a secret name typed wrong).

## Step 6: Connect the website to the backend

1. Open `assets/js/config.js` on GitHub and tap the pencil to edit.
2. Find `apiBase: ""` and paste your backend address between the quotes:
   `apiBase: "https://ethereal-curves-api.<your-subdomain>.workers.dev",`
3. Commit the change. In 1 to 2 minutes:
   - the chat button appears on the website (it replaces the floating WhatsApp button, and the
     chat still offers WhatsApp);
   - **etherealcurves.com/admin** is ready. Sign in with your `ADMIN_PASSWORD`.

**Tip:** on your phone, open etherealcurves.com/admin and choose *Add to Home Screen*.

---

## Day-to-day

- **Add or edit a product:** Products → **+ Add product** (or tap a product). Add photos, name,
  collection, price, shades or sizes, then **Save**.
- **Use the assistant:** Assistant tab → type or attach a photo, check the proposed change,
  tap **Apply**.
- **Confirm a payment:** the Orders tab shows a red number when a customer reports a payment.
  Open the order, check the transaction ID against your MoMo or bank message, then tap
  **Money received ✓**. If you can't find the money, tap **Not received** and give a reason;
  the customer sees it when they track the order.

## Good to know

- **Payments are checked by you.** MTN MoMo and Ecobank don't offer a way for the store to see
  payments automatically, so the customer sends the transaction ID and screenshot, and you
  confirm it. The chat never tells a customer they've paid until you confirm.
- **Grandpa AI credit.** Each chat message costs about 1 to 2 US cents. The backend limits each
  visitor to 40 messages per 10 minutes and the whole store to 3,000 messages a day
  (`CHAT_DAILY_LIMIT` in `backend/wrangler.toml`). Top up at libgrandpaai.com. If the credit runs
  out, the chat says so and points customers to WhatsApp; payments and tracking keep working.
- **AI can make mistakes.** The customer assistant only uses your real product list and settings,
  and the admin assistant never saves anything without your **Apply**, but read what it proposes.
- **Privacy.** Orders, phone numbers and payment screenshots are stored in your private
  Cloudflare storage, never in this public GitHub repository. Screenshots are deleted after 180 days.
- **Changing the password:** update the `ADMIN_PASSWORD` secret and run the workflow again.
- **Cloudflare free plan:** 100,000 requests a day, which is far more than the store needs.
