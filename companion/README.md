# Self-hosted library

Run the companion on a machine that can read your game folders. The server indexes file names and sizes and serves individual files over an authenticated API. It does not upload files or modify your library.

```text
library/
  3DS/
  Nintendo DS/
  Game Boy Advance/
    Homebrew/
  PSX/
```

Folder matching ignores capitalization, spaces, hyphens, and underscores. You can keep organizer folders above the system folders and subfolders inside them. The server recognizes common aliases such as `nds`, `n3ds`, `gba`, `gc`, `psx`, `ps2`, `genesis`, and `mame`. Hidden files and symbolic links are skipped. Use an image with the same basename as a file to give it a cover, such as `Example.nds` and `Example.png`. PNG, JPEG, and WebP covers up to 4 MB are supported. New files appear on the next catalog refresh, at most 15 seconds after the prior scan, plus scan time.

The catalog recognizes ROMs, `ports`, `recomps`, `BIOS`, and save folders such as `saves1`. It links saves and states to a game when the filename, system and edition information give a unique match. A paired image such as `Example.state3.png` is shown beside the save. BIOS names and system subfolders assign firmware to the corresponding system, and unmatched items stay under Unknown. The companion skips key files such as `prod.keys`. Ports and recompilations are listed as downloadable files and are never executed by the companion.

Alpha 1.13 adds folder aliases for Xbox, Xbox 360, PlayStation 3 and PC. Keep files such as `.xiso`, `.xex`, `.pkg`, `.wua` and PC installers in their platform folders. For a title stored as multiple unrelated files, an archive in that folder lets you download them together.

Artwork under a system's `images` folder supports names such as `Example-image.png` and `Example-marquee.png` for standard and wide artwork.

## Start the server

From this directory create a local `.env` file with:

```dotenv
LIBRARY_PATH=/absolute/path/to/your/library
LIBRARY_TOKEN=replace-with-a-random-token
# Optional separate token for changing settings
# LIBRARY_ADMIN_TOKEN=
# Optional SteamGridDB configuration for existing deployments
# STEAMGRIDDB_API_KEY=
# LIBRARY_AUTO_ARTWORK=false
```

Generate a token with `openssl rand -hex 32` or `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Treat it like a password. It grants read access to the configured library. The container runs as an unprivileged user and needs read access to the mounted folders.

```sh
docker compose up -d --build
```

If you use Node.js 24 directly, set `LIBRARY_DIR` and `LIBRARY_TOKEN` in the process environment, then run `node companion/server.mjs` from the repository root. By default it listens at `127.0.0.1:8787`.

## Connect Android

1. Give the backend an HTTPS address the Android device can reach, through your existing HTTPS reverse proxy or a private network. Keep the backend port bound to localhost. For example, with Caddy and a domain you control, use `caddy reverse-proxy --from library.example.com --to 127.0.0.1:8787`.
2. Open **Settings → Sources → Library server → Connect server**. Enter the HTTPS origin and access token. **Test server** verifies access and reports the companion version, number of game groups and number of systems.
3. Open **Library** and select a file. Downloads use the app's configured folder or prompt for a folder if that setting is enabled. The app stores its connection and opens the library on later launches. The Android device still needs a network route to the server.
4. To browse only the self-hosted library, turn off **Search Internet Archive** in the app's source settings.
5. To set up artwork, open **Settings → Sources → Library server** in the app. Choose **SteamGridDB**, **ScreenScraper** or **Local artwork only**. Save the provider credentials, then test the connection. ScreenScraper requires a developer ID and password and a ScreenScraper account. Automatic artwork is optional. In a game's **Artwork** panel, edit the search name and choose a portrait cover or wide preview. If both providers are configured, pick either one for a manual lookup. The selected provider receives the lookup title. With ScreenScraper the server also includes the system when recognized.
6. To share your profile between devices, connect them to the same companion and open **Settings → Profile → Create account** on the first device. Sign in with the same username and password on your other devices. A device profile works offline. A library account saves your display name and avatar on your companion. Alpha 1.08 also syncs height, face shape and eye shape. Existing profiles load with defaults for these options.
7. Alpha 1.09 adds optional favorites and search-tag sync to library accounts. Enable it from **Settings → Profile**. The account stores up to 64 favorites and 32 search tags. Existing account and artwork data load from the same state volume.
8. Use **Manage save** to assign an indexed save to a game, create a versioned backup or download a previous copy. Backups preserve up to eight distinct versions for each indexed save, with a 64 MB limit per copy. They are stored in the companion state volume. Android puts restored copies under `save-backups` by default, keeping the original library and emulator save files untouched.

Changes made from the app persist in the companion's `artwork` Docker volume or `LIBRARY_STATE_DIR`. Keep that volume when updating from an earlier release. It contains provider credentials, artwork preferences, cached ScreenScraper images and account data. Protect its backups. The app can change artwork settings, test the provider or rescan the mounted library. Change the mounted folder, TLS configuration and server-level tokens on the host. If you set a separate `LIBRARY_ADMIN_TOKEN`, use it when connecting the owner's app to manage server settings. Other devices can use the regular token.

The server API exposes a paginated catalog at `GET /v1/catalog` and streams an indexed file at `GET /v1/files/{id}`. The file endpoint supports byte ranges and ETags for interrupted transfers. Artwork search and selection use `GET` and `POST /v1/artwork/{id}`. All endpoints require `Authorization: Bearer <token>`. Server settings additionally require the administrator token when one is configured. Library files stay read-only.

Use **Versions and disc files** to select multiple files together. Keep the files belonging to a disc together when opening them in an emulator. Android library connections are supported in this build.
