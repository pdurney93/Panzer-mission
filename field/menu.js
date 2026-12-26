import { openFilmLab } from "./filmLab.js";
import { inApp, handheld } from "./touch.js";
export function createMenu(React, { jsx: h, jsxs: hs }) {
  const paths = {
    flag: "M5 21V4m0 1C10 0 14 9 20 4v10c-6 5-10-4-15 1",
    map: "M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3Zm7-3v17m6 3V5",
    book: "M12 6Q7 2 2 4v15q5-2 10 2 5-4 10-2V4q-5-2-10 2Zm0 0v15",
    arrow: "M9 5l7 7-7 7",
    back: "M15 5l-7 7 7 7",
    play: "M6 3v18l15-9Z",
    eye: "M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    cross: "M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  };
  const icon = (name, size = 18) =>
    h("svg", {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.75,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      children: h("path", { d: paths[name] }),
    });
  function Home({ game, state }) {
    const [setup, setSetup] = React.useState(false);
    React.useEffect(() => {
      const esc = (e) => {
        if (e.code === "Escape" && !state.modal) setSetup(false);
      };
      window.addEventListener("keydown", esc);
      return () => window.removeEventListener("keydown", esc);
    }, [state.modal]);
    if (setup)
      return h("button", {
        className: "home-back",
        onClick: () => setSetup(false),
        children: [icon("back", 16), "Main menu"],
      });
    const start = (mode) => () => {
      game.selectTitleMode(mode);
      setSetup(true);
    };
    const option = (label, image, onClick) =>
      hs(
        "button",
        {
          onClick,
          children: [
            icon(image, 21),
            h("span", { children: label }),
            icon("arrow", 16),
          ],
        },
        label,
      );
    return hs("main", {
      className: "home",
      children: [
        hs("div", {
          className: "home-inner",
          children: [
            hs("div", {
              className: "theater",
              children: [
                h("i", {}),
                "Western Front",
                h("em", {}),
                "April 1945",
              ],
            }),
            hs("h1", {
              children: ["IRON FRONT", h("span", { children: "COMMAND" })],
            }),
            hs("nav", {
              "aria-label": "Main menu",
              children: [
                state.hasSave &&
                  option("Continue operation", "play", () =>
                    game.continueGame(),
                  ),
                option("Campaigns", "flag", start("campaign")),
                option("Single missions", "map", start("mission")),
                option("Field manual", "book", () => game.openModal("help")),
              ],
            }),
          ],
        }),
        hs("div", {
          className: "edition",
          children: [
            !inApp &&
              h("button", {
                className: "fl-link",
                onClick: () => openFilmLab(),
                children: "Film lab",
              }),
            h("b", { children: "V.20" }),
            h("i", {}),
            "Offline edition",
          ],
        }),
      ],
    });
  }
  function Tools({ game, unit }) {
    const btn = (name, key, ico, act) =>
      hs("button", {
        onClick: act,
        "aria-label": name,
        title: name + " (" + key + ")",
        children: [
          icon(ico, 16),
          h("span", { children: name }),
          h("kbd", { children: key }),
        ],
      });
    if (unit)
      return hs("div", {
        className: "viewer field-tools",
        children: [
          hs("div", {
            children: [
              h("small", { children: "Unit inspection" }),
              h("strong", { children: unit.name }),
            ],
          }),
          h("button", {
            "aria-label": "Previous unit",
            onClick: () => game.inspectUnit(-1),
            children: icon("back"),
          }),
          h("button", {
            "aria-label": "Next unit",
            onClick: () => game.inspectUnit(1),
            children: icon("arrow"),
          }),
          h("div", {
            className: "hint",
            children: handheld
              ? "Drag to orbit  ·  Pinch to zoom"
              : "Drag to orbit  ·  Scroll to zoom",
          }),
          btn("Return to map", "V", "map", () => game.inspectUnit()),
        ],
      });
    return hs("div", {
      className: "field-tools",
      children: [
        btn("Inspect unit", "V", "eye", () => game.inspectUnit()),
        btn("Overview", "G", "map", () => game.view.resetCamera()),
        btn("Locate", "F", "cross", () => game.focusSelected()),
      ],
    });
  }
  return { Home, Tools };
}
