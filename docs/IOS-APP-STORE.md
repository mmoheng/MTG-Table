# Publishing MTG Table to the iOS App Store

The iOS project is already generated in `ios/` (Capacitor 8, Swift Package Manager, no CocoaPods).
What's left needs Apple's tools, so it has to happen on a Mac.

## What you need

- A Mac with **Xcode** (free from the Mac App Store).
- An **Apple Developer Program** membership ($99/year), at https://developer.apple.com/programs/
- Node.js 22+ on the Mac.

## 1. Build and open the project

```bash
git clone https://github.com/mmoheng/MTG-Table.git
cd MTG-Table
npm ci
VITE_DEFAULT_RELAY_URL=https://mtg.<your-tailnet>.ts.net npm run build   # your relay address
npx cap sync ios
npx cap open ios
```

Xcode opens `ios/App/App.xcodeproj`.

## 2. Sign the app

1. Select the **App** target, then **Signing & Capabilities**.
2. Tick **Automatically manage signing** and pick your **Team** (your developer account).
3. The bundle identifier is `io.github.mmoheng.mtgtable`. You can change it, but it must be unique and stay the same forever once published.

To try it on your own iPhone, plug it in, select it as the run target, and press ▶.

## 3. App icons and splash screen

```bash
npx @capacitor/assets generate --ios --assetPath assets
```

This uses the images in `assets/` (icon and splash). Replace them with your own artwork first if you'd like.

## 4. Create the App Store listing

In https://appstoreconnect.apple.com, go to **My Apps → + → New App**:

- Platform iOS, name "MTG Table" (or any name that's free), bundle ID `io.github.mmoheng.mtgtable`.
- Fill in the description, screenshots (6.7" and 6.5" iPhone sizes), category (Games → Card, or Utilities),
  age rating, and a privacy policy URL. A GitHub page saying "no personal data is collected; game
  state is only sent to the relay server when you share a table" is enough.

## 5. Upload and submit

1. In Xcode, select the destination **Any iOS Device (arm64)**, then **Product → Archive**.
2. In the Organizer, choose **Distribute App → App Store Connect → Upload**.
3. Back in App Store Connect, pick the build, then **Submit for Review**. Review usually takes 1–3 days.

**TestFlight:** before going public you can invite friends with TestFlight (in App Store Connect).
They install the TestFlight app and get your build without waiting for review of a public listing.

## Things Apple may flag

- **"Wizards of the Coast" / Magic trademarks:** keep the name and icon generic (no official logos or card frames)
  and mention in the description that it's unofficial fan content under the WotC Fan Content Policy.
- **Guideline 4.2 (minimum functionality):** apps that are "just a website" can be rejected. The offline
  life tracker, creature board and native install help. If it's rejected, mention those in your reply.

## Updating later

```bash
git pull && npm ci && npm run build && npx cap sync ios
```

Then bump the version and build number in Xcode, archive, and upload again.

## Android (Google Play)

The repo's **Android Build** workflow builds a signed APK when you push a `v*` tag. It needs these repository
secrets: `ANDROID_KEYSTORE_CONTENT`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. A Google Play developer
account is a one-time $25.
