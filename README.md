# Iron Front Command · v12

A turn-based WWII game for Android and desktop browsers. Plot a shared minute of action in WEGO, or play one side at a time in Sequential PG. Both options use the same six operations and two campaigns.

![Sherman M4A3 in the live 3D unit inspector](docs/sherman.png)

## Play on Android

Open **Iron-Front-Command-v12.apk** on a phone or tablet running Android 9 or newer. If prompted, allow the app you used to open the APK to install it. You can turn that permission off again after installation. Use an up-to-date Android System WebView with WebGL2 support. The app runs in landscape and includes the game, fonts and artwork. It requires no server or internet permission.

- Tap a unit and then a highlighted hex to move, or tap a spotted enemy to attack. Tap the selected unit's name at the bottom for more orders.
- Drag to pan, pinch to zoom and use the curved arrows to rotate the map. Tap the eye to inspect a unit, then drag to orbit.
- Tap **Execute turn** in WEGO. Use Android Back to close a panel, exit inspection or pause. On the main menu Back minimizes the game.
- The app saves locally when you leave during planning, including pending orders. Choose **Continue operation** to resume. Clearing app storage or uninstalling deletes these saves. Browser saves are separate.

Performance graphics are the default on touch devices. Switch to High in Preferences if your device runs comfortably. Turn replays work in the app. WebM export is available in supported desktop browsers.

![Havel Gate on a simulated 892 × 412 Android screen](docs/android.png)

## Play offline on desktop

1. Extract the full folder. Install Python 3 if needed.
2. On Windows, double-click **start-local.bat**. On macOS or Linux, run `python3 start-local.py` from the game directory.
3. Use the local address printed by the launcher in a WebGL2 browser. Leave the launcher running. No package installation or internet access is required to play once Python and the browser are available.

Saves use browser storage. To keep using an existing save, use the same browser profile, hostname and port. If v10 is running on port 8765, stop its launcher before starting this edition.

## First operation

Choose **Campaigns → Western Shield → Havel Gate → Begin operation**. Click a highlighted hex to plot a move. In WEGO, each unit holds by default until you give it orders. Press **Enter** to execute the turn.

| Control | Action |
|---|---|
| V | Inspect a friendly unit or return to the planning map |
| Left and right arrows in inspection | Browse the force without changing selection or orders |
| Drag and scroll | Orbit and zoom |
| Right drag or WASD | Pan the tactical map |
| G / F / L | Overview / centre selection / toggle labels |
| Q / E | Rotate camera |
| Space | Next ready unit |
| Escape | Leave inspection or pause the game |

The title uses illustrated key art. The screenshots on this page and in the [visual audit](AUDIT.md) show the actual WebGL scene. Use **Pause → Preferences → Graphics** to switch between High and Performance. Hardware acceleration is recommended.

![Operation Havel Gate at the start of WEGO planning](docs/orders.png)

## Build the Android APK

On Linux, install JDK 17, zip, Android SDK Platform 35 and Build Tools 35.0.1. Set `ANDROID_HOME` to the SDK directory. From the repository root run `./android/build.sh`. The script compiles the WebView activity, packages the offline files and signs and verifies `android/out/Iron-Front-Command-v12.apk`.

By default the script generates a local test key in `~/.android/iron-front-debug.p12`. Keep it private. Updates that preserve saved games require the same signing key. For a distribution build set `IRON_KEYSTORE`, `IRON_ALIAS` and `IRON_KEYPASS` to use your own signing key. Keep signing credentials outside the repository.

Run `python3 tests/touch.py` after building. The test serves files from the APK to Chromium with touch emulation and exercises controls, saves and turn execution. It requires Python Playwright and Chromium. Verify installation, graphics performance and lifecycle behavior separately on Android hardware.

## Project layout

- [android/](android/) contains the Android activity, manifest, icon and build script.
- [field/touch.js](field/touch.js) and [field/mobile.css](field/mobile.css) handle touch input and phone and tablet layouts.

- [field/renderer.js](field/renderer.js) builds terrain, vegetation, vehicle parts, infantry and materials using the existing Three.js instance.
- [field/menu.js](field/menu.js) and [field/command.css](field/command.css) implement the main menu, inspection controls and HUD styling.
- [assets/index-CsqUHKYJ.js](assets/index-CsqUHKYJ.js) is the reformatted production bundle supplied with v10, including engine and UI integration changes. The original component sources and build configuration were absent from that archive.
- [tests/smoke.py](tests/smoke.py) runs repeatable browser checks. For development, install Python Playwright and its Chromium browser, then run `python3 tests/smoke.py`. These dependencies are optional for players.

See [full play instructions](HOW-TO-RUN.txt) and [credits and notices](CREDITS.md).
