# r Shop

**A self-hosted game library and Archive downloader for Android handhelds.** Browse your server from a phone or handheld, save favorites, and download the files you choose. On a single screen, tap a tile for details. On compatible two-screen devices, the second screen previews the focused entry.

[Download Alpha 1.16](https://github.com/paulric6/r-shop/releases/tag/alpha-1.16) · [All releases](https://github.com/paulric6/r-shop/releases) · [Report a bug](https://github.com/paulric6/r-shop/issues/new)

<p>
  <img src="docs/screenshots/android-home.png" alt="r Shop home screen" width="240">
  <img src="docs/screenshots/android-files.png" alt="Public Internet Archive files in r Shop" width="240">
  <img src="docs/screenshots/android-profile.png" alt="The rotatable 3D avatar in Android settings" width="240">
</p>

<p>
  <img src="docs/screenshots/dual-screen-mockup.png" alt="Illustration of r Shop on an open dual-screen handheld" width="410"><br>
  <em>Illustration of the two-screen layout. The Android screenshots are shown above.</em>
</p>

## What you can do

- **Connect your library.** Point the companion at existing game folders. The Android app remembers the HTTPS address and opens the library when you return. [Server setup](companion/README.md)
- **Play your local files.** Use **Library → On this device** to browse the Android download folder and completed game downloads. Open a file through an installed emulator. melonDS accepts compatible DS games it has indexed. Other apps can receive files via Android's Open with chooser.
- **Manage versions and saves.** Group game files by title, select multiple files at once, and assign saves to games. The companion can keep up to eight distinct save snapshots. Restoring downloads a copy.
- **Review artwork.** Filter for missing covers or wide previews, flag incorrect images, and work through the review queue with your configured artwork provider.
- **Browse the Internet Archive.** Search Project Gutenberg and LibriVox or browse them by downloads, date added, or title. r Shop also searches filenames inside enabled add-on items and shows those matches as they arrive. Pasted and imported items are checked against the built-in sources or a recognized license declaration. Turn Archive search off in **Settings → Sources**.
- **Save favorites.** Save library files and Archive entries, and sort them by title, source, or date saved.
- **Make a 3D avatar.** Customize your profile and turn the figure with touch, keyboard or the D-pad. Share a look as a QR code or sync it with a companion account.
- **Save search tags.** Add your own named shortcuts from Home and apply them as filters in Archive search. Optional file extensions are matched against the final suffix of public filenames.
- **Use handheld controls.** Navigate with the D-pad or left stick, select with A, go back with B, and jump to search with Y. Touch works throughout the app. Settings has light and dark themes and separate volume controls for music and effects.
- **Use a second screen.** On Android devices that expose a compatible secondary display, r Shop can show game details while browsing and job status while the Downloads panel is open. You can turn the preview off in Settings.
- **Track your downloads.** See progress and speed in the queue and cancel active transfers. Select a destination through Android's folder picker.

## Install on Android

1. Download an APK from [Releases](https://github.com/paulric6/r-shop/releases) or build the current source. It requires Android 9 or newer.
2. Open the APK and allow installation from the app you used to open it if Android asks.
3. In r Shop, open **Settings → Downloads** and choose a writable folder. By default, Archive files go into its `archive` subfolder. Enable **Ask where to save each download** to choose a specific folder. Resuming uses the folder originally selected for that download.

Once a file transfer starts, Android's foreground service can keep it running while r Shop is in the background. Use **Settings → Downloads → Download notifications** to allow progress notifications. Keep the app available when preparing a TorBox download or advancing through queued files. If Android stops the service or the network breaks, reopen r Shop and choose **Resume**. A transfer continues when the server supports byte ranges and provides a matching strong ETag.

Use **Settings → Profile** to share a r Shop avatar as a QR code or apply a pasted avatar code. Outfit presets are stored on the device. Sign into the same companion on multiple devices and enable **Sync favorites and search tags** to share those lists with the account.

Install updates over the existing app to keep settings, saved folder access, add-ons and the encrypted TorBox key. The APK must have the same Android package ID and signing certificate as the installed version. Uninstalling or clearing app storage removes local settings.

Starting with Alpha 1.12, the app checks GitHub Releases automatically and shows a notice when a newer APK is available. To check manually, use **Settings → Sources → App updates**. r Shop verifies the APK against GitHub's SHA-256 digest and the installed app's signing certificate. Android asks you to approve the installation and may ask you to allow r Shop to install updates the first time.

<details>
<summary>Optional game browsing and TorBox</summary>

Games groups supported game files from enabled Archive add-ons. Links and file lists are checked against the Archive source policy. When an eligible item supplies a torrent, you can request an individual file through your TorBox account. TorBox may cache the whole torrent while r Shop requests a direct link for the selected file only. The optional extractor handles compatible ZIP and 7z files. The Android version encrypts the key with Android Keystore. Only TorBox is implemented in this alpha.

Games displays 12 games per full page. On Android, choose **SteamGridDB** or **ScreenScraper** in **Add-ons → Built-in → Game artwork**. SteamGridDB uses an API key. ScreenScraper uses a developer ID and password plus a user account. Credentials are encrypted on the device. Selected providers receive artwork lookups for visible games. Libretro supplies fallback Archive artwork. When the companion has no artwork provider, Android can use its saved SteamGridDB key for manual library searches and visible entries with missing covers. When you select a cover, the companion saves the image URL.

</details>

<details>
<summary>Optional community add-ons</summary>

Import a JSON file or paste JSON in **Add-ons → Community**. Packages stay local. Packages with Archive item references start disabled. Use **Check sources** to see which items the app can currently open. Reimport a JSON file with the same package ID to replace it. Updated packages with new Archive items require confirmation and reactivation. Packages contain IDs and metadata and can't execute code.

I maintain r Shop and its import tools. Add-on authors are responsible for what they create and share. Users choose which packages they enable and which files they access.

Version 1 accepts up to 16 distinct Archive item identifiers, 32 search tags and 12 quick lists. Enabled Archive lists appear at the top of **Archive**. An item list can open in **Files** or **Games**, with an optional system, search term and file extensions. Use `listed` to preserve the order of the items, `title` for A–Z, `recent` for date, or `relevance` for title matches. A built-in source list uses `source` (`gutenberg` or `librivoxaudio`) in place of `items`, opens in Files, and can sort by `popular`. Tags can specify a system, file extensions, or a search term. The Archive item ID below is illustrative.

Lists with `mode: "library"` open the connected companion. Use `librarySystem` for the displayed platform, `libraryKind` for `Game`, `Port`, `Recomp`, `Save` or `BIOS`, and `query` to prefilter by title. A list with `mode: "favorites"` opens saved games. These modes do not require Archive items. Library lists can sort by title, relevance or file modification time with the 1.13 companion. Tags can also use `librarySystem` and `libraryKind`.

```json
{
  "schemaVersion": 1,
  "id": "homebrew-examples",
  "name": "Homebrew examples",
  "collections": [
    { "identifier": "example-homebrew", "system": "GBA" }
  ],
  "tags": [
    { "name": "GBA", "system": "GBA", "extensions": ["gba"] }
  ],
  "lists": [
    { "id": "picks", "name": "GBA picks", "mode": "games", "sort": "listed",
      "items": ["example-homebrew"], "system": "GBA", "extensions": ["gba"] }
  ]
}
```

</details>

r Shop is an independent project and has no affiliation with the Internet Archive, TorBox, or Nintendo. It does not host the files listed by Archive search. Use it for files you have permission to download. An Archive license declaration is supplied by the uploader, and public-domain status can vary by country. [Internet Archive rights guidance](https://archivesupport.zendesk.com/hc/en-us/articles/360014759692-Rights)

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
