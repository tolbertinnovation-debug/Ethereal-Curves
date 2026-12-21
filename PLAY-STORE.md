# Ethereal Curves Android app and Google Play

## What the app is

The app opens **etherealcurves.com** full screen with the Ethereal Curves icon, name and gold splash
screen, with no browser bar. It is a *Trusted Web Activity*, the method Google recommends for shops
that already have a good mobile website.

- **Products, prices and photos update on their own.** Anything you change in the admin dashboard
  appears in the app too. You only build a new app version to change its icon, name or splash.
- Customers can shop, check out, pay, confirm payments, track orders and chat, exactly as on the website.
- Package name: `com.etherealcurves.app`. Android 7.0 and newer.

Files in this repository:

| Path | What it is |
|---|---|
| `android/` | The app project |
| `.github/workflows/android.yml` | Builds the app on GitHub |
| `android/store-listing/` | Play Store icon, feature graphic and 5 phone screenshots |
| `privacy.html` | Privacy policy (required by Google). **Read it and correct anything that's wrong.** |
| `.well-known/assetlinks.json` | Proves to Android that the app and the website belong together |

---

## Step 1: Add the app's signing key to GitHub (once)

Every version of the app must be signed with the same key. You received a file called
**android-upload-key.txt**. It contains the key and its password.

1. Open **Settings → Secrets and variables → Actions → New repository secret** in this repository.
2. Add two secrets, copying the values from the file:
   - `ANDROID_KEYSTORE_BASE64`: the long block of text (copy all of it)
   - `ANDROID_KEYSTORE_PASSWORD`: the password
3. **Keep a backup of android-upload-key.txt somewhere private**, for example your Google Drive.
   Don't post it anywhere public. If it is ever lost, Google can reset it (see "Lost key" below), but
   that takes a few days.

## Step 2: Build the app

1. Open **Actions → Build Android app → Run workflow**.
2. Version: `1.0.0` for the first one, then `1.0.1`, `1.0.2`... for each new build.
3. After about 3 minutes, open **Releases** (on the repository's main page). The new release has:
   - **`EtherealCurves-….apk`**: install it on any Android phone directly. Send the link to
     friends and customers. Android asks them to allow "Install unknown apps" for their browser.
   - **`EtherealCurves-….aab`**: the file you upload to Google Play.

## Step 3: Create your Google Play developer account

1. Go to **play.google.com/console** and sign up. It costs **US $25 once**.
2. Choose the account type:
   - **Organization** (The Ethereal Collective Inc.): needs a free **D-U-N-S number**
     (apply at dnb.com, which can take a few weeks). Organization accounts can publish without
     the testing period below.
   - **Personal**: quicker to open, but Google requires new personal accounts to run a
     **closed test with at least 12 testers for 14 days in a row** before the app can go public.
3. Complete the identity verification Google asks for (ID, and for organizations the business documents).

## Step 4: Create the app in Play Console

**Create app** → App name: `Ethereal Curves` · Default language: English · App · Free.

Then fill in **App content** (Play Console → Policy → App content):

| Question | Answer |
|---|---|
| Privacy policy | `https://etherealcurves.com/privacy.html` |
| App access | All functionality is available without special access |
| Ads | No, the app does not contain ads |
| Content rating | Fill in the questionnaire honestly. Category: shopping / reference. The app shows lingerie and shapewear product photos, so answer the nudity/suggestive content questions accordingly. |
| Target audience | 18 and over |
| News app | No |
| Government app | No |
| Financial features | My app doesn't provide any financial features (customers pay by MoMo or bank outside the app) |
| Health | No |

**Data safety**:
- Does your app collect or share user data? **Yes**
- Encrypted in transit? **Yes**. Can users ask for their data to be deleted? **Yes**, by email (see the privacy policy).
- Data collected, all for **App functionality** (and Customer support), none shared or sold:
  - Personal info: **Name, Email address, Phone number, Address**
  - Financial info: **Purchase history**, **Other financial info** (payment transaction ID)
  - Photos: **Photos** (optional payment screenshot)
  - Messages: **Other in-app messages** (chat with the shopping assistant)

## Step 5: Store listing

**Grow → Store presence → Main store listing**:

- **Short description** (80 characters max):
  `Luxury beauty & curve-loving intimates. Shop, pay with MoMo & track orders.`
- **Full description**:

```
Ethereal Curves is luxury designed for you. A Liberian beauty and lifestyle brand made for
melanin-rich skin and full-figured women.

SHOP THE COLLECTIONS
• Makeup: lipsticks, glosses, foundations and powders in shades made for you
• Radiance: skincare, body shimmer and glow
• Sculpture: seamless shapewear that smooths and moves with you
• Intimates & Lingerie: bras and sets in fuller-figure sizes
• Essentials, Accessories, Essence and Vitality

EASY ORDERING IN LIBERIA
• Pay with Lonestar MTN Mobile Money, Ecobank transfer or cash on delivery
• Send your transaction ID and screenshot in the app to confirm your payment
• Track your order from payment to delivery
• Free delivery in Monrovia on orders over $50, and shipping to all 15 counties

PERSONAL HELP
• Ask our shopping assistant about products, shades, delivery and payment
• Chat with our team on WhatsApp any time

Soft Power. Quiet Luxury. Luxury designed for you.
```

- **App icon**: `android/store-listing/app-icon-512.png`
- **Feature graphic**: `android/store-listing/feature-graphic.png`
- **Phone screenshots**: the five `android/store-listing/phone-*.png` files, in order
- Category: **Shopping** · Contact email: etherealcurves55@gmail.com · Website: https://etherealcurves.com

## Step 6: Upload and release

1. **Test and release → Testing → Closed testing** (or Internal testing first) → Create release.
2. Accept **Play App Signing** (recommended), then upload the **.aab** from Step 2.
3. Personal accounts: add at least 12 testers (their Gmail addresses), share the opt-in link,
   and keep the test running for 14 days. Then apply for **Production**.
4. Google reviews the app, usually within a few days.

## Step 7: Send the Play signing fingerprint (important)

After your first upload, Google signs the app with its own key. Copy:
**Play Console → Test and release → Setup → App signing → "App signing key certificate" → SHA-256 fingerprint**
and send it to your developer (or add it to `.well-known/assetlinks.json` next to the existing one).
Until it is added, the Play Store version shows a small browser address bar at the top.
The APK from GitHub Releases already works without it.

---

## Updating the app later

- **Products, prices, design and settings**: just use the admin dashboard or update the website. The app
  shows the changes straight away; no new version is needed.
- **New app version** (icon, name, splash): run Step 2 with a higher version number, then upload the new
  .aab in Play Console → Production → Create new release.

## Lost key

If the signing key is lost, ask Google to reset it: Play Console → Setup → App signing →
**Request upload key reset**. You will then need a new key in Step 1.
