# Video Speed Shortcuts

[![Release](https://img.shields.io/github/v/release/chenghsj/video-speed-shortcuts?display_name=tag&sort=semver&label=release&logo=github&logoColor=white)](https://github.com/chenghsj/video-speed-shortcuts/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-2EA44F)](LICENSE)
[![Privacy: No data collected](https://img.shields.io/badge/privacy-no_data_collected-2EA44F)](PRIVACY.md)
![Manifest V3](https://img.shields.io/badge/manifest-v3-4285F4)
![Chromium](https://img.shields.io/badge/Chromium-111%2B-4285F4?logo=googlechrome&logoColor=white)
![Firefox](https://img.shields.io/badge/Firefox-142%2B-FF7139?logo=firefoxbrowser&logoColor=white)

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/video-speed-shortcuts/bpeaikhaccabhfijfgijmgbmjbbhipjg)
[![Microsoft Edge Add-ons](docs/assets/edge.svg)](https://microsoftedge.microsoft.com/addons/detail/video-speed-shortcuts/doffmlcohipbjamkfdeaamnlbfjcegob)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-Install-FF7139?logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/firefox/addon/video-speed-shortcuts/)

A Manifest V3 browser extension that controls standard HTML5 video elements without relying on Netflix or other site-specific APIs. Store packages are built for Chromium and Firefox.

## Features

- Hold `Space` to temporarily play at a configurable speed; release to restore the previous speed.
- Short-press `Space` to play or pause.
- After you move to a button or similar control with `Tab`, `Space` and `Enter` operate that control. Click the page to give them back to the player.
- Increase speed with `Shift + >` (`Shift + .`); hold to keep increasing. A video already above the configured maximum keeps its speed.
- Decrease speed with `Shift + <` (`Shift + ,`); hold to keep decreasing. A video already below the configured minimum keeps its speed.
- Reset speed with `Shift + /`.
- Jump directly to your preferred speed with `Shift + "`. To add more speeds, open **Settings → General → Shortcuts → Preferred speeds → Add**, enter a multiplier, and optionally record a key. Each added speed has its own shortcuts and enable switch.
- In the shortcut editor, focus a recording field and press a key combination. Choose **Add shortcut** for another way to trigger the same action. Each action accepts up to three shortcuts. **Save** applies the full set.
- To record a media key, focus the shortcut field and press the key. For example, assign **Next track** to 2× and **Previous track** to 1.25×. Recording works when the browser delivers the key to the field. During playback, bindings also work with supported Media Session controls on video pages. The browser selects the active media session. Modifier combinations require a keyboard event. After installing, reload already-open video pages to enable Media Session controls there. After an update, the popup offers to reload tabs still running the previous shortcuts.
- Enable or disable individual shortcut actions, record custom keys, and configure speed range, step, target speed, hold speed, and hold delay. Global and per-site target speeds share the configured minimum but may exceed the step-adjustment maximum, up to 4×.
- Use the popup for quick enable/disable controls, indicator visibility, language, and theme.
- Under **Settings → Sites**, the first switch (**Apply rule**) pauses or resumes the entire rule. Pausing keeps its settings and lets the next matching parent rule or your general settings apply. Each row shows whether shortcuts work on that site, their speeds, and whether hints appear on the video. Expand a row to see more speeds, or use the pencil to edit all of these together. Leave a speed blank to follow its general speed. To add an intranet host with a one-word name, enter its full URL, such as `http://nas/`; that rule does not include subdomains. Use the trash icon to delete one rule, or **Select** to edit or delete several. A batch edit updates only the options you change, and batch actions apply only to the selected rules you can see.
- Detect the interface language automatically, or choose English, Traditional Chinese, Simplified Chinese, Japanese, or Korean; choose System, Light, or Dark theme.
- Extension names, descriptions, and toolbar tooltips support the same five languages and follow the browser language, with English as the fallback.
- When a page contains multiple videos, select the picture-in-picture or fullscreen video first, then the one playing. A video you paused takes priority over a muted, looping background. Hidden videos that have not played are ignored, so `Space` still scrolls the page.
- Run in website frames where extension content scripts are allowed.

## Development

Node.js 22 is used for release builds.

```sh
npm ci
npm test
npm run build
```

`npm run build` creates the Chromium and Firefox builds in `dist/chromium` and `dist/firefox`.

### Load an unpacked build

For Chromium:

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Select **Load unpacked** and choose `dist/chromium`.

For Firefox, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and choose `dist/firefox/manifest.json`.

To rebuild only one browser target, run `npm run build:chromium` or `npm run build:firefox`.

## Release builds

Localized names, descriptions, and Edge search terms are available in [Store listing copy](docs/store-listings.md).

To build both store packages locally, run:

```sh
npm run build:release
```

The unpacked builds are written to `dist/chromium` and `dist/firefox`. The **Build store releases** GitHub Actions workflow can also be run manually and provides these downloadable artifacts for 30 days:

| Artifact | Contents | Purpose |
| --- | --- | --- |
| `video-speed-shortcuts-chromium` | `video-speed-shortcuts-<version>-chromium.zip` | Upload to the Chrome Web Store |
| `video-speed-shortcuts-firefox` | Firefox extension and source ZIP files | Upload the extension to Firefox Add-ons and its source separately for AMO review |
| `video-speed-shortcuts-checksums` | `SHA256SUMS` | Verify all generated ZIP files |

The installable ZIP files contain `manifest.json` at their archive root and can be uploaded directly to their respective store dashboards.

### Publish a release

Start from a clean worktree. Set the intended version without creating a commit or tag:

```sh
npm version 0.3.4 --no-git-tag-version
```

Then create a non-empty, version-specific release notes file, for example:

```text
.github/release-notes/v0.3.4.md
```

The `overrides` entry in `package.json` replaces a vulnerable HTML parser used by `@crxjs/vite-plugin` at build time. Remove it once the plugin depends on a fixed version.

Run the local release checks, commit the version metadata and release notes, create the matching annotated tag, and push both:

```sh
npm test
npm run build:release
git diff --check
git add package.json package-lock.json .github/release-notes/v0.3.4.md
git commit -m "Release 0.3.4"
git tag -a v0.3.4 -m "Video Speed Shortcuts 0.3.4"
git push origin HEAD --follow-tags
```

Replace `0.3.4` with the intended version. A tag such as `v0.3.4` must match the version in `package.json`, and `.github/release-notes/v0.3.4.md` must exist and contain the release description. Pushing the tag runs tests, typechecking, browser-specific manifest validation, Firefox `web-ext` linting, and packaging. The workflow fails instead of publishing an undocumented release when the notes file is missing or empty. It then creates a GitHub Release containing:

- `video-speed-shortcuts-<version>-chromium.zip`
- `video-speed-shortcuts-<version>-firefox.zip`
- `video-speed-shortcuts-<version>-firefox-source.zip`
- `SHA256SUMS`

### Verify downloads

Place `SHA256SUMS` beside all downloaded ZIP files, then run one of the following commands.

Linux:

```sh
sha256sum -c SHA256SUMS
```

macOS:

```sh
shasum -a 256 -c SHA256SUMS
```

Every listed file should report `OK`.

### Firefox source submission

The Firefox artifact also contains a separate `firefox-source.zip` for AMO review. It is not an installable extension package. Reviewers can reproduce the submitted Firefox package on Ubuntu 24.04 with Node.js 22 by extracting the source archive and running:

```sh
npm ci
npm run build:firefox
```

The reproduced extension is written to `dist/firefox`.

## Privacy and permissions

Video Speed Shortcuts does not collect or transmit personal, browsing, technical, or usage data to the developer or third parties. All fonts and application assets are bundled with the extension. See the full [Privacy Policy](PRIVACY.md).

- `storage` stores playback settings, shortcuts, language, theme, and site rules in browser-managed synchronized storage.
- `scripting` activates the content script in already-open web tabs when the extension is first installed.
- `<all_urls>` lets playback shortcuts work on standard HTML5 videos across websites and inside permitted frames.

On upgrade, the new version imports existing shortcuts and site rules. Versions 0.4.0 and later synchronize their settings separately from older releases. Once migrated, edits on an older device stay with that version. Large settings are compressed and split across sync items as needed. JSON backups retain their original format.

If only part of a settings update has arrived, the popup and settings page wait for the remaining data. After 10 seconds you can keep waiting or choose **Replace incomplete settings**. The extension keeps a local recovery copy and uses the latest complete settings available on that device. If there is no complete copy, it restores the defaults and keeps the synced on/off setting if it has already arrived.

The extension uses shared shadcn-style UI primitives in `src/components/ui` for both the popup and options page. Settings are synchronized through `chrome.storage.sync`, including the selected locale and theme.

## Contributing

Bug reports, feature requests, and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development and submission workflow. Security vulnerabilities should be reported privately according to [SECURITY.md](SECURITY.md).

## License

Video Speed Shortcuts is open source software licensed under the [MIT License](LICENSE).

## Browser limitations

The extension works with normal HTML5 `<video>` elements. Browser-internal pages, protected extension pages, videos inside closed shadow roots, and some cross-origin iframe focus arrangements cannot be controlled by a content script. The `<all_urls>` permission is required so the feature can run across websites.
