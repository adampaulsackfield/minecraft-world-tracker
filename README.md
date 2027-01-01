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
2. Upload `index.html` and this README to the repository root and commit to the `main` branch.
3. Go to the repository's **Settings → Pages**.
4. Under Build and deployment, choose **Deploy from a branch**, then select `main` and `/ (root)`. Save.
5. When deployment completes, GitHub will show the URL, usually `https://YOUR-USERNAME.github.io/minecraft-world-tracker/`.

No build process, external dependencies, paid backend, API keys or database required.

## Data and privacy

Project statuses, notes, coordinates, materials and shulker boxes are saved in the browser's localStorage after saving a project or toggling completion. They do not get committed into the public repository. Notes and shulker records are local to one browser/profile and site origin. They do not synchronise automatically across devices. Use Backup to export JSON and Import to restore it on another device or after clearing browser storage. Import replaces existing data after confirmation. Keep a backup before switching from a local file to GitHub Pages.

The initial checklist reflects the latest reported state; unconfirmed projects stay planned or in progress. You can edit any project and add or remove items. The advancement checklist is a roadmap, not a live connection to your Minecraft save.

## Development roadmap

See [the development roadmap issue](https://github.com/adampaulsackfield/minecraft-world-tracker/issues/1) for planned improvements: structured coordinates, material tracking, cloud synchronisation and a private API, read-only world-save inventory and advancement scanning, and an optional live Fabric integration. These are planned features rather than currently available functionality.
