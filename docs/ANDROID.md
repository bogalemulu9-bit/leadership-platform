# Android app with phone alerts

The installed app does everything the web version does. It also adds phone alerts (push notifications), fingerprint or face unlock, and the camera for signatures and evidence photos. You build it once with Expo's free build service, then share the `.apk` file with the pilot group. No Play Store is needed for the pilot.

Do the steps below on a computer with Node.js 22 (Windows, Mac or Linux), not on the server. This takes about an hour the first time.

## 1. Accounts you need

- **Expo** (free): sign up at expo.dev. Expo builds the app and delivers the alerts.
- **Firebase** (free): sign in at console.firebase.google.com with a Google account. Android delivers alerts through Firebase.

## 2. Connect the project to Expo

```bash
cd frontend
npm install
npx eas-cli login
npx eas-cli init          # creates the project and writes its id into app.json
```

Open `frontend/eas.json` and replace `https://leaders.example.com` (twice) with your own address from DEPLOY.md step 2, for example `https://leaders.yourbank.com`.

## 3. Set up Firebase for alerts

1. In the Firebase console: **Add project**, name it (for example *Bank Leadership*), Google Analytics not needed.
2. **Add app > Android**. Package name: `com.blp.app` (must match `android.package` in `app.json`). Register the app.
3. Download **google-services.json** and put it in `frontend/` (next to `app.json`). The app picks it up by itself.
4. In Firebase: **Project settings > Service accounts > Generate new private key**. A JSON file downloads. Keep it private: it is a key, like a password.
5. Give that key to Expo:

```bash
npx eas-cli credentials
```

Choose **Android > preview > Google Service Account > Manage your Google Service Account Key for Push Notifications (FCM V1) > Set up > Upload a new key**, and choose the JSON file from step 4.

## 4. Build the app

```bash
npx eas-cli build -p android --profile preview
```

The build runs on Expo's servers (10 to 20 minutes). At the end you get a link and a QR code for the `.apk` file.

## 5. Install it on the pilot phones

1. Open the link on the phone, or scan the QR code, and download the file.
2. Android asks to allow installing from this source: allow it for the browser (or for Telegram, if you shared the file there).
3. Open **Bank Leadership**, sign in, and press **Allow** when it asks about notifications.

To check that alerts work: as the director, give a task to an area manager who has the app. Their phone should show it within a few seconds, and tapping it should open the task.

## What people control

In **Settings > Notifications** each person chooses:

- **Alerts on this phone**: on or off.
- **Morning summary**: around 07:30 (bank time), today's appointments, tasks due, letters to sign and findings due. Sent only if something is there.
- **Appointment reminders**: before each appointment, as set on the appointment.
- **Quiet at night**: no phone alerts from 22:00 to 06:00. The alerts still wait under the bell.

Signing out stops alerts on that phone. Phones where the app was removed are forgotten automatically.

## New versions

Raise `"version"` in `app.json` (for example to `1.0.1`), build again (step 4) and share the new file. Phones install it over the old one and stay signed in.

## If alerts do not arrive

- **Settings > Notifications** has *Alerts on this phone* on, and *Quiet at night* is not active right now.
- In the phone's own settings, notifications for Bank Leadership are allowed, and battery saving does not block the app (on some Tecno, Infinix and Samsung phones: Settings > Battery > allow background activity).
- `google-services.json` was in `frontend/` when you built, and the FCM V1 key was uploaded (step 3). If not, fix it and build again.
- On the server: `curl -s https://your-domain/api/health` shows `failedToday`. A number above 0 means a delivery failed; `docker compose logs api | grep push` shows why.
- If you turned on **Enhanced push security** in your Expo account, create an access token in Expo (Account settings > Access tokens), put it in `EXPO_ACCESS_TOKEN` in the server's `.env`, and run `docker compose up -d`.

## iPhone

The same project builds for iPhone (`npx eas-cli build -p ios --profile production`). It needs an Apple Developer account (99 USD a year), and installing goes through TestFlight. For a pilot on Android phones this is not needed.
