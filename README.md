# World Ledger

A no-dependency static web app for a Minecraft survival world. It starts with a comprehensive farm, infrastructure, combat, equipment, armour trim, exploration, collections, advancement and building checklist.

## Run locally

Open `index.html` in a browser, or serve the directory with:

```sh
python -m http.server 8000
```

Then visit http://localhost:8000/.

## Free hosting with GitHub Pages

1. Create a **public** repository on GitHub, for example `minecraft-world-tracker`.
2. Upload `index.html`, `drive-sync.js` and this README to the repository root and commit to the `main` branch.
3. Go to the repository's **Settings → Pages**.
4. Under Build and deployment, choose **Deploy from a branch**, then select `main` and `/ (root)`. Save.
5. When deployment completes, GitHub will show the URL, usually `https://YOUR-USERNAME.github.io/minecraft-world-tracker/`.

No build process, paid backend or database required. Optional Google Drive sync loads Google's sign-in library only when you open its settings.

## Data and privacy

Project statuses, notes, coordinates, materials and shulker boxes are saved in the browser's localStorage after saving a project or toggling completion. They do not get committed into the public repository. By default, notes and shulker records are local to one browser/profile and site origin. Optional Google Drive sync allows you to share a private JSON file across devices. Use Backup to export JSON and Import to restore it on another device or after clearing browser storage. Import replaces existing data after confirmation. Keep a backup before switching from a local file to GitHub Pages.

The initial checklist reflects the latest reported state; unconfirmed projects stay planned or in progress. You can edit any project and add or remove items. The advancement checklist is a roadmap, not a live connection to your Minecraft save.

## Google Drive sync

The app still works offline without configuration. Your existing local checklist and downloaded backups are compatible. To enable sync, use the **same** Google OAuth web client ID on all devices.

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project (for example, World Ledger).
2. [Enable the Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in that project.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure branding (World Ledger and your contact email), audience (External for a personal Google account), and add your own Google account as a test user if the app remains in testing. In Data Access, add the non-sensitive `https://www.googleapis.com/auth/drive.file` scope.
4. In [Clients](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Under Authorized JavaScript origins, add `https://adampaulsackfield.github.io` (no path or trailing slash). For local development, you may also authorise `http://localhost:8000`. No redirect URI is needed for this popup flow.
5. Copy the **client ID**, ending in `.apps.googleusercontent.com`. Do not share or use the client secret.
6. Open the hosted World Ledger app, press **Google Drive**, paste the same client ID and press **Connect Google Drive**. Select your Google account and consent to Drive access. If Google presents an unverified testing-app warning, continue only if you recognise your own project.
7. On your device with the most recent progress, confirm creating `world-ledger.json` if no sync file exists. The app creates it in your regular My Drive, not in a hidden app data folder. It does not replace pre-existing manual backup files. If you want to start from a previously exported backup, import it on this device before connecting.
8. On the second device, open the same site, enter the same client ID, connect to the same account and allow the app to load the existing cloud copy. If both devices contain differences, choose which copy to keep after backing up both.

The app saves changes locally first, uploads after a short delay, and checks Drive periodically while connected and visible. Access tokens are kept only in memory; after closing/reloading the app or expiry, reconnect using the Google Drive button. Offline changes remain local until the next successful sync. If you have conflicting edits, the app stops rather than automatically choosing a winner; it preserves a local recovery backup when you resolve a conflict. It checks the remote copy again before upload and uses an available ETag precondition; concurrent writes are not guaranteed to be atomic across all Drive responses, so avoid editing the same world simultaneously on two devices. Regular manual backups are still recommended.

The OAuth scope grants access to files created or explicitly authorised for this app. Your cloud file stays in your Google Drive, and your notes and item locations are not committed to GitHub. The client ID is public configuration, but the access token and client secret must never be committed. To disconnect, use the app's Disconnect button; to revoke permission, use Google's connected-app settings. To remove the cloud data, delete the private sync file yourself. The app never deletes your Drive files. A connected assistant may be able to read the user-visible file if its separate Google Drive connection grants access; the app does not automatically grant that assistant permissions.

### Testing

Run `node --test tests/drive-sync.test.cjs` on Node 20+ for mock Drive request, sync, conflict and recovery tests. A real authorised Google account is still required for end-to-end testing.

## Development roadmap

See [the development roadmap issue](https://github.com/adampaulsackfield/minecraft-world-tracker/issues/1) for planned improvements: structured coordinates, material tracking, Google Drive synchronisation and future assistant access, read-only world-save inventory and advancement scanning, and an optional live Fabric integration. Google Drive sync is implemented but needs OAuth configuration and live account testing; the other roadmap items are planned.
