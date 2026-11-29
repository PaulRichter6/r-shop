# r Shop

**An Internet Archive downloader for Android handhelds.** Search the Archive, open an item, and choose the files to save. Use touch or a controller to browse. On compatible dual-screen devices, the second screen shows a game preview or download status.

[Download Alpha 1.04 for Android](https://github.com/PaulRichter6/r-shop/releases/tag/alpha-1.04-public) · [Report a bug](https://github.com/PaulRichter6/r-shop/issues/new)

<p>
  <img src="docs/screenshots/android-home.png" alt="r Shop home screen" width="240">
  <img src="docs/screenshots/android-files.png" alt="Public Internet Archive files in r Shop" width="240">
</p>

<p>
  <img src="docs/screenshots/dual-screen-mockup.png" alt="Illustration of r Shop on an open dual-screen handheld" width="410"><br>
  <em>Illustration of the two-screen layout. The Android screenshots are shown above.</em>
</p>

## What you can do

- **Search or paste an Archive link.** Browse public files across media types, filter an item's file list, and select individual downloads. PDFs, audio, video, and other public files download directly without a provider account.
- **Save search tags.** Add your own named shortcuts from Home and apply them as filters in Archive search. Optional file extensions are matched against the final suffix of public filenames.
- **Use handheld controls.** Navigate with the D-pad or left stick, select with A, go back with B, and jump to search with Y. Touch works throughout the app. Settings has light and dark themes and separate volume controls for music and effects.
- **Use a second screen.** On Android devices that expose a compatible secondary display, r Shop can show game details while browsing and job status while the Downloads panel is open. You can turn the preview off in Settings.
- **Track your downloads.** See progress and speed in the queue and cancel active transfers. Select a destination through Android's folder picker.

## Install on Android

1. Download the APK from the [Alpha 1.04 release](https://github.com/PaulRichter6/r-shop/releases/tag/alpha-1.04-public). It requires Android 9 or newer.
2. Open the APK and allow installation from the app you used to open it if Android asks.
3. In r Shop, open **Settings → Download storage**, choose a writable folder, and save. By default, files selected in **Archive → Files** go into its `archive` subfolder. Enable **Ask where to save each download** to choose a specific folder for every new download. Resuming uses the folder originally selected for that download.

Keep r Shop open during transfers. Unfinished Android downloads stay in the queue across restarts. Choose **Resume** to continue when the server supports byte ranges and provides a matching strong ETag. Otherwise r Shop starts the transfer over. Borrow-only items and files that require an Archive login are outside this release.

Install updates over the existing app to keep settings, saved folder access, add-ons and the encrypted TorBox key. The APK must have the same Android package ID and signing certificate as the installed version. Uninstalling or clearing app storage removes local settings.

<details>
<summary>Optional game browsing and TorBox</summary>

The Games view groups supported file listings by system and version. With your own TorBox key, you can download a selected file from a public torrent. TorBox may cache the whole torrent while r Shop requests a direct link for the selected file only. The optional extractor handles compatible ZIP and 7z files. The Android version encrypts the key with Android Keystore. Only TorBox is implemented in this alpha.

Games displays 12 games per full page. **Add-ons → Built-in → Game artwork** enables Libretro covers and screenshots. On Android, an optional SteamGridDB API key fills in missing covers when a title matches unambiguously. The key is encrypted on the device. The providers receive artwork lookups for visible games, and SteamGridDB receives the game title when the fallback is used. Turning off the add-on leaves the original Internet Archive imagery available.

</details>

<details>
<summary>Optional community add-ons</summary>

Import a JSON file or paste JSON in **Add-ons → Community**. Packages stay local. Tag-only packages are enabled when installed. Packages with Archive item references start disabled. Packages contain IDs and metadata and can't execute code. r Shop ships without third-party packages or preselected collections and has no community directory.

I maintain r Shop and its import tools. Add-on authors are responsible for what they create and share. Users choose which packages they enable and which files they access.

Version 1 accepts a package ID, a display name, up to 16 distinct Archive item identifiers, and up to 32 search tags. Packages can contain tags alone. The optional system code classifies game files when the collection metadata is ambiguous. The ID below is illustrative.

```json
{
  "schemaVersion": 1,
  "id": "homebrew-examples",
  "name": "Homebrew examples",
  "collections": [
    { "identifier": "example-homebrew", "system": "GBA" }
  ]
}
```

</details>

r Shop is an independent project and has no affiliation with the Internet Archive, TorBox, or Nintendo. Use it for files you have permission to download. r Shop does not host or distribute the files listed by Archive search.

## Build and contribute

Requires Node.js 24, JDK 21, and Android SDK 36. Set `ANDROID_HOME` to your SDK directory.

```sh
npm ci
npm test
npm run build
cd android
./gradlew assembleDebug
```

On Windows, use `gradlew.bat assembleDebug`. The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. If using a Unix checkout, the Gradle wrapper must be executable.

Run `npm run dev` for the browser frontend. The repository also contains an experimental Electron wrapper. The public alpha release is for Android.

| Path | Purpose |
| --- | --- |
| `src/components/` | Search, file listings, settings, downloads, and add-ons |
| `src/hooks/` | Controller navigation and audio |
| `src/services/` | Internet Archive, TorBox, artwork, and add-on validation |
| `src/platform/` | Android bridge adapter and second-screen interface |
| `android/` | Android wrapper, storage, encrypted settings, and download implementation |
| `tests/` | Service fixtures |

When reporting a bug, include your Android version, device model, and steps to reproduce it. For display bugs, mention which screens were connected. Remove credentials, private links, and personal paths from logs.

[Internet Archive Advanced Search](https://archive.org/advancedsearch.php) · [Internet Archive Metadata API](https://archive.org/developers/md-read.html) · [TorBox API](https://api-docs.torbox.app/docs/torrents)
