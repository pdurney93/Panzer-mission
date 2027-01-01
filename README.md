# Iron Front Command

A turn-based WWII wargame inspired by the PC strategy games of the 1990s. Iron Front Command combines the simultaneous orders of *Combat Mission* with the hex maps and linked campaigns of *Panzer General*.

**[Play in your browser](https://pdurney93.github.io/Panzer-mission/)** · [Offline play](#offline-play) · [Game guide](GAME-GUIDE.md) · [Report a bug](https://github.com/pdurney93/Panzer-mission/issues)

![A Panzer IV firing through trees during the second turn of Havel Gate](docs/panzer4-v19.jpg)

## Your first battle

1. Choose **Campaigns → Western Shield → Havel Gate → Begin operation**.
2. Select the M8 Greyhound and click a highlighted hex to send it ahead. Use **V** to inspect the unit and **V** again to return to the map.
3. Give the rest of your force orders or leave them in place to defend. Press **Enter** or tap **Execute turn** to watch the next minute unfold.

In **WEGO**, both sides plan at the same time. Watch the replay to see where your scouts made contact and which units had a clear shot. In **Sequential PG**, each side moves and fights in turn.

Use a WebGL2 browser with hardware acceleration. On a phone or tablet, play in landscape and pinch to zoom. Saves stay in the browser and device you used to play. The Android app and offline desktop game keep separate saves.

## Campaigns

Version 28 includes **18 scenarios across five campaigns**. Play any mission on its own or carry surviving units and their experience into the next battle.

| Campaign | Side | Missions |
| --- | --- | ---: |
| Western Shield | Allies | 3 |
| Iron Ring | Axis | 3 |
| Market Garden: Arnhem | Allies | 4 |
| Normandy: Overlord to Falaise | Allies | 5 |
| German Counterstroke | Axis | 3 |

The Western Front campaigns take you from the Normandy beaches to Arnhem Bridge. I hope to add Soviet campaigns on the Eastern Front and explore other theatres as the game grows.

The maps are tactical interpretations of historical locations. Some units use stand-in models. See the [scenario list and design notes](GAME-GUIDE.md#campaigns-and-scenarios-in-v28) for details.

## Offline play

**Desktop** · [Download the repository ZIP](https://github.com/pdurney93/Panzer-mission/archive/refs/heads/main.zip), extract it and install Python 3 if needed. On Windows, double-click `start-local.bat`. On macOS or Linux, run `python3 start-local.py` in the extracted directory. Keep the launcher open while playing.

**Android 9 or newer** · The [Android build guide](GAME-GUIDE.md#build-the-android-apk) explains how to create the offline APK. For immediate play, open the [browser version](https://pdurney93.github.io/Panzer-mission/) on your device.

## Development and licensing

[Controls and play instructions](HOW-TO-RUN.txt) · [Version notes and technical guide](GAME-GUIDE.md) · [Project layout](GAME-GUIDE.md#project-layout) · [Offline rendering](docs/CINEMATIC_OFFLINE.md)

Original project code is licensed under [Apache 2.0](LICENSE). The inherited v10 game, Kimi scaffold, bundled files in `assets/`, third-party libraries and media are excluded from that grant. See [licence scope and credits](CREDITS.md#licence-scope) and [NOTICE](NOTICE) before reusing or redistributing files.
