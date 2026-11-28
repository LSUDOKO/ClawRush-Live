# ClawRush Live on Solana Seeker

Track: **Best Seeker Mobile App** (Solana Mobile).

ClawRush Live ships to Seeker as a native Android app, `xyz.clawrush.live`, that wraps the same
mobile-first PWA served at <https://clawrush-live.adoranto737.workers.dev>. This is the packaging
Solana Mobile documents for PWAs on the dApp Store: a **Trusted Web Activity (TWA)** built with
Bubblewrap.

## How it works on the phone

| Piece | What happens |
|---|---|
| **TWA shell** | `mobile/android/` is a Bubblewrap project. Its `LauncherActivity` (androidbrowserhelper) opens the site full-screen in the phone's Chrome engine, portrait, with the `#12041f` theme on the status and nav bars and a splash screen made from `app/public/icon.png`. You get the same Chrome as the mobile web app (WebGL cabinet, service worker, MediaRecorder) with no browser UI. |
| **No URL bar (Digital Asset Links)** | `app/public/.well-known/assetlinks.json` lists the SHA-256 fingerprint of the release signing key. Chrome fetches it from the site and checks it against the APK's signature. If they match, the app runs as a verified TWA with no address bar. If the file is missing or the key differs, Chrome falls back to a Custom Tab with a thin URL bar, which still works. |
| **Wallet: MWA + Seed Vault** | `app/src/components/Providers.tsx` registers Mobile Wallet Adapter (`@solana-mobile/wallet-standard-mobile`). On Seeker, "Connect" fires a `solana-wallet://` intent, and the Seeker wallet (or Phantom/Solflare) opens. Every `move_claw`, `drop` and cash-out is signed in **Seed Vault**, the hardware-backed key store, then the app takes focus again. The app never sees a private key. |
| **Voice controls (mic)** | Hold the mic button and say "left, left, forward a bit, drop". `app/src/lib/voice.ts` records with `getUserMedia` + `MediaRecorder` and sends the clip to the `voice` edge function (ElevenLabs Scribe). It turns the clip into claw transactions. On first use Chrome asks for mic permission for the site, and the TWA hands Android's runtime prompt to Chrome. `_headers` allows `microphone=(self)`. |
| **Haptics** | `app/src/lib/sound.ts` `buzz()` calls `navigator.vibrate`. Seeker gives a short tick on each move, a longer pulse on drop and a pattern on a win. This works in the TWA as it does in Chrome. |
| **Network** | Solana devnet. Prizes, leaderboard and lobby work as on the web, because they are the same site. |

Because the shell only loads the live site, a web deploy updates the phone app. A new APK is only
needed when the package metadata (name, icon, colours, version) changes.

## Files

| Path | What it is |
|---|---|
| `mobile/android/` | Bubblewrap TWA project (`twa-manifest.json` is its source of truth; Gradle 8.11 wrapper, AGP 8.9) |
| `mobile/dist/clawrush-live.apk` | signed release APK (git-ignored, rebuild below) |
| `mobile/dapp-store/config.yaml` | dApp Store CLI config: catalog text, media, APK path |
| `app/public/.well-known/assetlinks.json` | Digital Asset Links for TWA verification |
| `keys/android-release.jks` + `keys/android-release.txt` | release keystore (alias `android`) and its password, **git-ignored, back them up**. Every future update must be signed with this key. |

Release key SHA-256:
`C1:DE:43:B3:2E:42:07:94:45:80:FE:A5:D1:A1:ED:AC:13:83:64:30:43:25:82:BB:71:3E:F1:97:F1:D7:7C:47`

## Install the APK

```bash
adb devices                                   # Seeker with USB debugging on
adb install -r mobile/dist/clawrush-live.apk
adb shell monkey -p xyz.clawrush.live 1       # launch
adb exec-out screencap -p > mobile/dist/seeker.png
```

You can also copy the APK to the phone and open it (allow "install unknown apps" for the file
manager).

Check that the TWA is verified (no URL bar) once the site is deployed:

```bash
curl -s https://clawrush-live.adoranto737.workers.dev/.well-known/assetlinks.json
# Google's checker:
curl -s "https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://clawrush-live.adoranto737.workers.dev&relation=delegate_permission/common.handle_all_urls"
```

## Rebuild

JDK 21 and the Android SDK at `~/Android/Sdk`.

```bash
cd mobile/android
echo "sdk.dir=$HOME/Android/Sdk" > local.properties
JAVA_HOME=/usr/lib/jvm/java-21-openjdk ./gradlew assembleRelease --no-daemon
PW="$(cat ../../keys/android-release.txt)"
BT=~/Android/Sdk/build-tools/36.0.0
$BT/zipalign -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk /tmp/aligned.apk
$BT/apksigner sign --ks ../../keys/android-release.jks --ks-key-alias android \
  --ks-pass env:PW --key-pass env:PW --out ../dist/clawrush-live.apk /tmp/aligned.apk
$BT/apksigner verify --print-certs ../dist/clawrush-live.apk
```

Raise `appVersionCode` / `appVersionName` in `twa-manifest.json` and `app/build.gradle` on every
release, because the dApp Store rejects a version code it has already seen. After you change
`twa-manifest.json`, run `npx @bubblewrap/cli update` (it fetches the web manifest and icon from
the deployed site). `bubblewrap build` only works if `~/.bubblewrap/config.json` points at a
full SDK. The Gradle steps above are what produced this APK.

## Publish to the Solana dApp Store

Nothing has been published or minted yet. Publishing spends a small amount of mainnet SOL for the
NFT mints and ArDrive/Irys storage of the media.

1. **Publisher wallet:** make a dedicated keypair and fund it with about 0.2 SOL on mainnet:
   `solana-keygen new -o ~/clawrush-publisher.json`. Keep it out of the repo.
2. **Media:** `mobile/dapp-store/media/banner.png` (1200x600) is ready. Add four portrait
   screenshots of at least 1080 px wide, taken on the Seeker (`adb exec-out screencap -p >
   mobile/dapp-store/media/screenshot_1.png`). Fill the email placeholders in `config.yaml` and
   point `privacy_policy_url` at a real privacy page.
3. **Option A: Publisher Portal (current recommended flow).** Create the publisher and app at
   <https://publish.solanamobile.com>, upload the APK and the catalog text from `config.yaml`,
   and mint the App NFT there. For later versions:
   ```bash
   npm i -g @solana-mobile/dapp-store-cli
   export DAPP_STORE_API_KEY=...        # portal > Settings > API keys
   dapp-store --apk-file mobile/dist/clawrush-live.apk --keypair ~/clawrush-publisher.json \
     --whats-new "First release for Solana Seeker."
   ```
4. **Option B: legacy NFT CLI with `config.yaml`.** Run from `mobile/dapp-store/`:
   ```bash
   npx @solana-mobile/dapp-store-cli validate -k ~/clawrush-publisher.json -b ~/Android/Sdk/build-tools/36.0.0
   npx @solana-mobile/dapp-store-cli create publisher -k ~/clawrush-publisher.json -u https://api.mainnet-beta.solana.com
   npx @solana-mobile/dapp-store-cli create app       -k ~/clawrush-publisher.json -u https://api.mainnet-beta.solana.com
   npx @solana-mobile/dapp-store-cli create release   -k ~/clawrush-publisher.json -b ~/Android/Sdk/build-tools/36.0.0 -u https://api.mainnet-beta.solana.com
   npx @solana-mobile/dapp-store-cli publish submit   -k ~/clawrush-publisher.json -u https://api.mainnet-beta.solana.com \
     --requestor-is-authorized --complies-with-solana-dapp-store-policies
   ```
   The CLI writes the minted addresses back into `config.yaml`. Commit those, because they are
   public.
5. Solana Mobile reviews the submission (usually a few business days) before it goes live.

Store policy notes: the app uses devnet tokens with no real-money gambling, so mention that in the
testing instructions (already in `config.yaml`). The APK must be signed with a key that is not
the Android debug key (done).
