// Platform hooks shared by the standalone Android wrapper and touch browsers.
export const inApp = /IronFrontAndroid\//.test(navigator.userAgent);
export const handheld = inApp || matchMedia("(pointer: coarse) and (hover: none)").matches;
export const compact = () =>
  handheld || innerWidth <= 820 || innerHeight <= 570;
if (inApp) document.documentElement.classList.add("android-app");

// OrbitControls owns every drag and pinch. A tap survives only a single short,
// stationary pointer sequence, even if a second contact lifts before the first.
export function installMapInput(game, on) {
  const canvas = game.canvas;
  const contacts = new Set();
  let tap;
  const far = (e) =>
    Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > (tap.touch ? 9 : 7);
  function clear() {
    contacts.clear();
    tap = null;
  }
  on(window, "blur", clear);
  on(canvas, "pointerdown", (e) => {
    contacts.add(e.pointerId);
    tap =
      contacts.size === 1 && e.isPrimary
        ? {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            button: e.button,
            start: e.timeStamp,
            touch: e.pointerType !== "mouse",
          }
        : null;
  });
  on(canvas, "pointermove", (e) => {
    if (tap && far(e)) tap = null;
    if (e.pointerType === "mouse" && !e.buttons && !game.inspection)
      game.handleHover(e.clientX, e.clientY);
  });
  on(canvas, "pointerup", (e) => {
    contacts.delete(e.pointerId);
    if (!tap || tap.id !== e.pointerId) return;
    const order = tap;
    const cancel =
      far(e) ||
      contacts.size ||
      (order.touch && e.timeStamp - order.start > 440);
    tap = null;
    if (cancel || game.inspection) return;
    if (order.button === 0) game.handlePrimary(e.clientX, e.clientY);
    else if (!order.touch && order.button === 2)
      game.handleSecondary(e.clientX, e.clientY);
  });
  on(canvas, "pointercancel", (e) => {
    contacts.delete(e.pointerId);
    tap = null;
  });
  on(canvas, "pointerleave", (e) => {
    if (e.pointerType === "mouse" && game.hoverHex !== null) {
      game.hoverHex = null;
      game.refreshView();
    }
  });
}

export function androidBack(game) {
  if (game.labOpen) {
    document.querySelector(".film-lab [data-fl=exit]")?.click();
    return true;
  }
  if (!game.topModal && !game.playback && !game.inspection) {
    const close = document.querySelector(
      ".home-back, .mobile-quickbar [aria-expanded=true], .unit-toggle[aria-expanded=true]",
    );
    if (close) {
      close.click();
      return true;
    }
    if (game.basePhase === "title") return false;
  }
  game.handleKeyDown(
    new KeyboardEvent("keydown", { code: "Escape", key: "Escape" }),
  );
  return true;
}
export function suspend(game) {
  if (
    game.basePhase === "playing" &&
    game.engine.state.status === "active" &&
    game.engine.state.activeSide === 0
  ) {
    game.persistSave(true);
  }
  if (game.playback && !game.playback.paused && !game.playback.recording)
    game.togglePlaybackPause();
  game.audio.ctx?.suspend().catch(() => {});
}
