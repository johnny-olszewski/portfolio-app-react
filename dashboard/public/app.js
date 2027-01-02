// Starts the page and moves between screens.
import { homePage, redraw, resetHome } from "./home.js";
import { refresh, state } from "./store.js";
import { $, animate, calm, h, hideToast, toast } from "./ui.js";
import { fitNotes, workoutPage } from "./workout.js";

function requirementsPage() {
  const groups = Map.groupBy(state.requirements, ({ category }) => category);
  return [
    h(
      "div",
      { class: "wrap page" },
      h("h1", {}, "Requirements"),
      h("p", { class: "soft" }, "Claude reads these before it writes a workout. To change one, ask Claude."),
      [...groups].map(([category, list]) => [
        h("h2", {}, category),
        h(
          "ul",
          { class: "req" },
          list.map(({ text }) => h("li", {}, text)),
        ),
      ]),
    ),
  ];
}

/** Which screen an address shows. Workouts sit one level deeper than the tabs. */
function place(hash) {
  const id = hash.match(/^#workout-([\w-]+)$/)?.[1];
  const workout = hash === "#workout" ? state?.now : state?.log.find((past) => past.id === id);
  return workout ? { workout, depth: 1 } : { tab: hash === "#requirements" ? hash : "#home", depth: 0 };
}

function render() {
  const { workout, tab } = place(location.hash);
  const color = (workout ?? state?.now ?? state?.log[0])?.day ?? "A";
  document.documentElement.dataset.day = color;
  const page = () => {
    if (!state) return [h("p", { class: "wrap page soft" }, "Loading")];
    return workout ? workoutPage(workout) : tab === "#home" ? homePage() : requirementsPage();
  };
  $("#app").replaceChildren(...page());
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === (tab ?? "#home")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  fitNotes($("#app"));
}

let shown = null;
const scrolls = {}; // where each tab was scrolled to
const rememberScroll = () => shown?.tab && (scrolls[shown.tab] = scrollY);

function show() {
  hideToast();
  const from = shown;
  shown = place(location.hash);
  const draw = () => {
    render();
    scrollTo(0, shown.depth ? 0 : (scrolls[shown.tab] ?? 0));
  };
  if (!from || calm()) return draw();
  if (document.startViewTransition) document.startViewTransition(draw).ready.catch(() => {});
  else {
    draw();
    animate($("#app"), [{ opacity: 0 }, { opacity: 1 }]);
  }
}

export function go(hash) {
  rememberScroll();
  if (hash === "#home" && shown?.workout && !state.now) scrolls["#home"] = 0;
  if (location.hash === hash) show();
  else {
    history.pushState(null, "", hash);
    show();
  }
}

$("nav").addEventListener("click", (event) => {
  rememberScroll();
  // Home always leads back to today, even from another day.
  if (event.target.hash !== "#home") return;
  resetHome();
  scrolls["#home"] = 0;
  if (shown?.tab !== "#home" || !state) return;
  event.preventDefault();
  redraw();
  scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
});
addEventListener("popstate", show);

document.addEventListener("refreshed", () => {
  const scroll = scrollY;
  shown = place(location.hash);
  render();
  scrollTo(0, scroll);
});
document.addEventListener("refused", ({ detail }) => toast(detail ?? "That change couldn’t be saved."));

show();
refresh();
navigator.serviceWorker?.register("/sw.js").catch((error) => console.warn("Won’t open offline:", error));
