# Step 4: mobile

**State: works on localhost** on an Android emulator (API 37), in Expo Go and as an installed release APK. Not tried on a real phone or an iPhone.

The phone signs in on its own. It does not take over the browser's session, and it keeps its refresh token and device key in the phone's secure storage.

## Run it on the BIONS backend

`npx expo start` uses Firebase unless you say otherwise. In `mobile/bions-mobile/.env.development.local`:

```
EXPO_PUBLIC_BACKEND=api
```

In `mobile/bions-mobile/.env`, the address of the API without `/api/v1`:

| Where the app runs | `EXPO_PUBLIC_API_BASE_URL` | Also needed |
| --- | --- | --- |
| Android emulator | `http://localhost:3000` | The two `adb reverse` commands below. On Android 17 `http://10.0.2.2:3000` does not work: see below |
| Phone on the same Wi-Fi | `http://<IP of this computer>:3000` | The API started with `npm --prefix backend run dev`, and `HOST=0.0.0.0` in `backend/.env` while you test; set it back after. The gateway setup (2b in the [README](README.md#run-everything)) does not work here: its API is open for this computer only. On Android 17, Expo Go also needs the permission for the local network; not tried on a real phone |
| Installed APK | An `https://` address on the internet | A hosted backend |

Then, in `mobile/bions-mobile`:

```powershell
npx expo start -c
```

**On the emulator**, give it a way to this computer. Do this again each time the emulator starts:

```powershell
& "$env:LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" reverse tcp:3000 tcp:3000
```

```powershell
& "$env:LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" reverse tcp:8081 tcp:8081
```

```powershell
& "$env:LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" shell am start -a android.intent.action.VIEW -d exp://127.0.0.1:8081 host.exp.exponent
```

Why not `10.0.2.2`: Android 17 keeps apps away from local network addresses until they have the permission `ACCESS_LOCAL_NETWORK`. Expo Go did not have it, so every request timed out, while the same address answered in the emulator's own shell.

The full walk by hand is in [UJI-ALUR.md](../../mobile/bions-mobile/docs/UJI-ALUR.md) (Indonesian).

## What changed

| Change | Why |
| --- | --- |
| After "this device was removed", the app forgets its old device key | A removed phone could never sign in again: the backend refused the old key every time |
| The message now says that a new code will be asked | It told people to do something that did not help |

**For the reviewer:** the guides say an app must never change a removed device's identity to get around the removal. The app does make a new device key here, but it gets around nothing: the old key and its sessions stay blocked, and the person needs the password and a new code by e-mail, as on any new phone.

## Changes of 28 December 2026

From the check against the [four guides of version 1.2](09-four-guides-check.md).

| Change | Why |
| --- | --- |
| The approved terms text is shown before a new customer accepts it | The phone recorded a "yes" to a text nobody saw |
| "Ganti sandi" in the settings | A stolen password could not be replaced |
| An order or transfer without a clear answer is settled first. After three checks the customer may let it go, with a warning | A second try could do it twice |
| The eye button also on Order | Amounts stayed visible there |
| A release build stops without a correct `https://` address, and holds no Firebase | A mistake was only seen in the finished app |
| Each kind of build has its own app name, so they can be installed next to each other | The class version and the BIONS version looked the same |

## The release APK, 28 December 2026

Built on this computer, signed with a test key, for the address of the production run. It is not kept in the project, because it is of no use anywhere else. How to build one: [BUILD.md](../../mobile/bions-mobile/docs/BUILD.md) (Indonesian).

| Check | Result |
| --- | --- |
| Starts and works without the development server | PASS |
| Buy an order; the web shows the same one | PASS |
| Withdraw, with the answer lost and the line dead: "Memastikan hasil transfer", then done once | PASS |
| Old price: "Perbarui harga dulu sebelum mengirim", and sending is off | PASS |
| Orders paused by an admin: says so, sends nothing | PASS |
| App switcher on the review of a withdrawal | PASS: only black |
| New password: signed out, and in again | PASS |
| Signed out, closed and opened again: still signed out | PASS |

## Different from the guide on purpose

| The guide | Here | Why |
| --- | --- | --- |
| Read `GET /me` right after signing in | Not done | The answer of the sign-in already holds the same person |
| After an ended token, repeat only reads | Changes are repeated too | The server refuses an ended token before it does anything, so nothing can happen twice |
| Sign out when a refresh gets no answer | The session stays | Signing people out on a bad connection helps nobody; the server still decides |

## Checks on 27 December 2026

| Check | Result |
| --- | --- |
| Tests | PASS: 248 unit and 33 screen tests |
| Same account, run, cash and orders as in the browser | PASS |
| Lost replies on an order | PASS: found again, no second order |
| An order made on the web, cancelled on the phone | PASS |
| Phone removed on the web | PASS: signed out; the second try asks for a code; signed in again |
| API stopped while the app is open | PASS: "Anda sedang offline", the last data with its time, and "Coba lagi" works |
| Balance hidden again after leaving the app | PASS |
| Two customers after each other on one phone | PASS: each saw only their own balance (Rp101.111.111 and Rp102.222.222), nothing of the other showed while loading, and the balance was hidden again after the switch |
| App closed completely and opened again | PASS: still signed in |
| Server not reachable when the app starts | PASS: "Sesi Anda belum bisa dibuka", with "Coba lagi" |
| Balance in Android's app switcher | PASS since 28 December 2026, in Expo Go on the emulator: an empty page while money is visible |
| No private value in the bundle | PASS. Since 28 December it has no Firebase in it at all |

### The app switcher

Android takes its picture of the app before the app can cover the balance. So closing the balance was never enough, and the picture showed the full amount.

Since 28 December 2026 the app sets Android's own protection (`FLAG_SECURE`, through Expo's `expo-screen-capture`) while money is visible, and lifts it one second later (`src/hooks/useScreenShield.js`). The owner chose this over hiding only the switcher's picture, because it works on every Android version and could be tested without an APK.

| Where | Protected |
| --- | --- |
| Beranda, Portofolio, Order and the stock page | While the page is open and the balance is shown (the eye) |
| Transfer, its review and its result; order ticket, order review, order result and order detail | Always, because they show the amounts of the transfer or order itself |
| All other screens | No |

**The price:** on a protected screen nobody can take a screenshot or record a video on the phone. For a demo of ordering, record the emulator's window on the computer.

Checked on the emulator (Android 17). Without the protection, the switcher showed the full balance. With it, the switcher's page was empty on Beranda, the transfer screen and the order review. On the other three cash screens Android reported the protection as on. Portofolio uses the same switch as Beranda and was not looked at separately. With the balance hidden, the switcher shows the page as before, and a screenshot of a stock page works.

### The eye button

Since 28 December 2026 the eye is one choice, saved in the account (`PUT /me/preferences`), the same on the phone and the web. It stays as chosen on every page, after leaving the app and after signing in again. Before, the phone closed the balance each time, as guide v1.3 §4.3 and §9.1 ask; the owner chose the web's behaviour. Until the choice is known, for example without a connection, the balance is hidden.

With the balance hidden, the transfer and order pages hide cash, buying power, fees and past amounts too. What is being typed and the terms of the order stay readable.

## Open

- iPhone: the app covers the balance while it is not in front, but this was never looked at, and the protection above is for Android only.
- A real phone and an iPhone, including tapping an order notification.
- There is no lint for the phone app.
- The features that only the web has, listed in [00-gaps.md](00-gaps.md#mobile).

## Log

- **28 Dec 2026, bug check:** the eye button above; registration (small letters, agreement tick, the server's refusal shown at its field); posts up to 3,000 characters; two more report reasons; limits counted as the server counts them; a pasted "1.000.000,00" no longer becomes a hundred times larger. 318 logic and 62 screen tests pass, and the main steps were seen on the emulator with the real backend.
- **28 Dec 2026, later:** the changes above, and the release APK on the emulator. 315 logic and 51 screen tests pass.
- **28 Dec 2026:** "Posisi Anda" on the stock page now follows the eye too, so its value and profit start hidden. Tested by a screen test, not looked at on a phone.
- **28 Dec 2026:** the app switcher fixed and seen on the emulator, with the real backend. 248 unit and 36 screen tests pass.
- **27 Dec 2026:** the app ran on the real backend next to the web; the device key problem was found and fixed.
- **27 Dec 2026:** switching accounts tried on the emulator (Android 17). Found why `10.0.2.2` does not work there. No change in the app.
