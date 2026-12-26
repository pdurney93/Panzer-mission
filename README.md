# Iron Front Command · v11

A turn-based WWII game for desktop browsers. Plot a shared minute of action in WEGO, or play one side at a time in Sequential PG. Both options use the same six operations and two campaigns.

![Sherman M4A3 in the live 3D unit inspector](docs/sherman.png)

## Play offline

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

## Project layout

- [field/renderer.js](field/renderer.js) builds terrain, vegetation, vehicle parts, infantry and materials using the existing Three.js instance.
- [field/menu.js](field/menu.js) and [field/command.css](field/command.css) implement the main menu, inspection controls and HUD styling.
- [assets/index-CsqUHKYJ.js](assets/index-CsqUHKYJ.js) is the reformatted production bundle supplied with v10, including engine and UI integration changes. The original component sources and build configuration were absent from that archive.
- [tests/smoke.py](tests/smoke.py) runs repeatable browser checks. For development, install Python Playwright and its Chromium browser, then run `python3 tests/smoke.py`. These dependencies are optional for players.

See [full play instructions](HOW-TO-RUN.txt) and [credits and notices](CREDITS.md).
