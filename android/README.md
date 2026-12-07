# RGCB ReConnect for Android

The Android app is a **Trusted Web Activity**: it opens the live website full-screen in Chrome, with the
ReConnect icon, splash screen and no address bar. Every website update reaches the app at once (no app update
needed), Google sign-in works exactly as on the web, and links to the site in emails open in the app.

- Package name: `com.rgcbreconnect.app`
- Opens: `https://rgcbreconnect.vercel.app/home` (change with the GitHub variable `TWA_HOST`, e.g. for your own domain)
- The website proves it owns the app at `/.well-known/assetlinks.json`

## Build it (GitHub does this, nothing to install)

1. **Add two secrets** in GitHub → the repository → Settings → Secrets and variables → Actions → *New repository secret*:
   - `ANDROID_KEYSTORE_BASE64`: the whole contents of `keystore-base64.txt`
   - `ANDROID_KEYSTORE_PASSWORD`: the contents of `password.txt`
2. GitHub → **Actions** → *Android app* → **Run workflow**.
3. When it finishes (about 5 minutes), open the run and download **rgcb-reconnect-android-N** at the bottom. Inside:
   - `…-app-release.apk`: install directly on any Android phone (share it on WhatsApp/Drive; phones ask to allow
     "install unknown apps" once).
   - `…-app-release.aab`: upload this to the Google Play Console.

Without the secrets the workflow still runs, but makes a test APK only (it shows an address bar).

## Keep the signing key safe

The key (`rgcb-reconnect-upload.keystore` and its password) signs every version. Keep a copy somewhere private
(e.g. a password manager or a private Drive folder). **Never commit it: this repository is public.** If you publish on
Play with *Play App Signing* (the default), a lost upload key can be reset by Google.

Upload key SHA-256 fingerprint (public, already in the website's assetlinks):
`80:0C:1B:A5:EE:4E:F2:CA:60:04:26:48:F1:E5:86:20:19:55:77:BD:F0:B8:05:31:E4:00:98:C8:4C:3B:79:C0`

## Publishing on Google Play

1. Create a Google Play developer account (one-time US$25) at https://play.google.com/console.
2. Create an app → upload the `.aab` to *Internal testing* first, try it, then *Production*.
3. Play re-signs the app with its own key. Copy that key's **SHA-256** from Play Console → Test and release →
   *App integrity* → App signing, and add it in **Vercel → Settings → Environment Variables** as
   `ANDROID_CERT_SHA256` (comma-separate if more than one), then redeploy. Without this, the Play version shows an
   address bar.
4. Store listing: use `public/icons/icon-512.png` as the icon. Say in the description that it is an independent
   alumni network, not an official RGCB app.

## Updating the app

Usually nothing: changes to the website appear in the app instantly. Rebuild (Run workflow) only to change the
icon, name, splash screen or domain. Each build has a higher version number, so Play accepts it.
