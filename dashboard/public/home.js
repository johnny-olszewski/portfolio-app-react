// Home: this week on top, with the chosen day below it. The week opens into the month.
import { go } from "./app.js";
import { isLogged } from "./plan.js";
import { state } from "./store.js";
import { $, addDays, animate, calm, dayKey, h, icon, shortDay, when } from "./ui.js";
import { pair, tally } from "./workout.js";

let chosen = null; // the day picked, or null for today
let month = null; // the first of the month on show, or null while only the week is
export function resetHome() {
  chosen = null;
  month = null;
}

const isToday = (date) => dayKey(date) === dayKey(new Date());
export const backLabel = () => (chosen && !isToday(chosen) ? shortDay(chosen) : "Today");

/** The next workout waits on today, and moves along each day until it is done. Once today has a finished one, it waits on tomorrow. */
function nextDate() {
  const today = new Date();
  return addDays(today, state.log.some(({ date }) => date === dayKey(today)) ? 1 : 0);
}
const workoutsOn = (date) => [
  ...state.log.filter((workout) => workout.date === dayKey(date)),
  ...(state.now && dayKey(nextDate()) === dayKey(date) ? [state.now] : []),
];

export const homePage = () => [h("div", { class: "wrap" }, homeScreen())];

function homeScreen() {
  const date = chosen ?? new Date();
  const workouts = workoutsOn(date);
  const toggle = () => {
    month = month ? null : new Date(date.getFullYear(), date.getMonth(), 1);
    redraw();
  };
  return h(
    "div",
    { class: "screen" },
    h(
      "section",
      { class: "cal", id: "cal" },
      month ? monthView() : weekView(date),
      h(
        "button",
        { class: "grow", id: "grow", "aria-expanded": String(Boolean(month)), onclick: toggle },
        month ? "Show week" : "Show month",
      ),
    ),
    workouts.map(card),
    !workouts.length && h("p", { class: "soft empty" }, emptyText(date)),
  );
}

function emptyText(date) {
  if (!isToday(date) || state.now) return "Nothing on this day.";
  return state.days.length
    ? "Your next workout will show here once it’s ready."
    : "No routine yet. Ask Claude to add one.";
}

function heading(title, step, isLast, showToday) {
  const arrow = (id, label, direction) =>
    h(
      "button",
      {
        id,
        class: id,
        "aria-label": label,
        disabled: direction > 0 && isLast,
        onclick: () => step(direction),
      },
      icon("back"),
    );
  return h(
    "div",
    { class: "month" },
    h("h1", {}, title),
    h(
      "div",
      {},
      showToday && h("button", { class: "quiet", id: "to-today", onclick: () => pick(new Date()) }, "Today"),
      arrow("prev", "Earlier", -1),
      arrow("fwd", "Later", 1),
    ),
  );
}

const grid = (first, weeks, day) => [
  h(
    "div",
    { class: "week names", "aria-hidden": "true" },
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => h("span", {}, name)),
  ),
  h(
    "div",
    { id: "grid" },
    Array.from({ length: weeks }, (_, week) =>
      h(
        "div",
        { class: "week" },
        Array.from({ length: 7 }, (_, index) => day(addDays(first, week * 7 + index))),
      ),
    ),
  ),
];

function weekView(date) {
  const first = addDays(date, -date.getDay());
  const step = (direction) => {
    chosen = addDays(date, direction * 7);
    redraw(direction);
  };
  return [
    heading(isToday(date) ? "Today" : shortDay(date), step, addDays(first, 6) >= nextDate(), !isToday(date)),
    grid(first, 1, (day) => dayButton(day, dayKey(day) === dayKey(date) ? "chosen" : "")),
  ];
}

function monthView() {
  const [year, index] = [month.getFullYear(), month.getMonth()];
  const weeks = Math.ceil((month.getDay() + new Date(year, index + 1, 0).getDate()) / 7);
  const step = (direction) => {
    month = new Date(year, index + direction, 1);
    redraw(direction);
  };
  return [
    heading(
      month.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      step,
      new Date(year, index + 1, 1) > nextDate(),
    ),
    grid(addDays(month, -month.getDay()), weeks, (day) => dayButton(day, day.getMonth() === index ? "" : "other")),
  ];
}

/** One icon per kind of activity. Only lifting for now. Muted means it's planned but not done. */
function dayButton(date, extra) {
  const workouts = workoutsOn(date);
  const upcoming = workouts.length > 0 && workouts.every((workout) => workout === state.now);
  const label = workouts.length
    ? `, ${workouts.map(({ name }) => name).join(", ")}${upcoming ? ", not done yet" : ""}`
    : "";
  return h(
    "button",
    {
      class: ["day num", isToday(date) && "now", extra].filter(Boolean).join(" "),
      id: `day-${dayKey(date)}`,
      "aria-pressed": String(extra === "chosen"),
      "aria-label": when(date) + label,
      onclick: () => pick(date),
    },
    h("span", {}, String(date.getDate())),
    workouts.length > 0 && h("span", { class: `mark${upcoming ? " next" : ""}` }, icon("lift")),
  );
}

function pick(date) {
  chosen = date;
  month = null;
  redraw();
}

/** Redraws after a tap, sliding in the direction of travel and growing between week and month. */
export function redraw(direction = 0) {
  const height = $("#cal").offsetHeight;
  const focused = document.activeElement?.id;
  $(".screen").replaceWith(homeScreen());
  document.getElementById(focused)?.focus({ preventScroll: true });
  if (calm()) return;
  const calendar = $("#cal");
  if (calendar.offsetHeight !== height) {
    calendar.style.overflow = "hidden";
    animate(calendar, [{ height: `${height}px` }, { height: `${calendar.offsetHeight}px` }], 320).finished.then(
      () => (calendar.style.overflow = ""),
      () => {},
    );
  }
  animate($("#grid"), [
    { opacity: 0, transform: `translateX(${direction * 36}px)` },
    { opacity: 1, transform: "none" },
  ]);
}

function card(workout) {
  const upcoming = workout === state.now;
  const { all, done } = tally(workout);
  const moves = workout.blocks
    .filter((block) => !block.skip)
    .flatMap((block) => block.moves)
    .filter((move) => upcoming || move.sets.some(isLogged));
  const heaviest = (move) =>
    move.sets
      .filter(isLogged)
      .reduce((best, set) => ((Number(set.w) - Number(best.w) || Number(set.r) - Number(best.r)) > 0 ? set : best));
  const status = upcoming
    ? done
      ? `${done} of ${all} sets done`
      : `Not done yet, ${all} sets`
    : `${when(workout.date)}, ${done} ${done === 1 ? "set" : "sets"}. Heaviest set of each:`;
  return h(
    "button",
    {
      class: `detail${upcoming ? " next" : ""}`,
      "data-day": workout.day,
      onclick: () => go(upcoming ? "#workout" : `#workout-${workout.id}`),
    },
    h("b", {}, workout.name),
    h("div", { class: "soft num" }, status),
    h(
      "dl",
      { class: "num" },
      moves.map((move) => {
        const best = !upcoming && heaviest(move);
        return [
          h("dt", {}, move.name),
          h("dd", {}, best ? pair(best.w, best.r) : `${move.sets.length} × ${move.lo} to ${move.hi}`),
        ];
      }),
    ),
    h(
      "span",
      { class: "go" },
      upcoming ? (done ? "Continue workout" : "Start workout") : ["Open workout", icon("back")],
    ),
  );
}
