// The phone's copy of the data. Every change is kept here first and sent when there is signal.
import { $, dayKey, h } from "./ui.js";

const STATE = "dashboard-state";
const OUTBOX = "dashboard-outbox";
const RETRY_AFTER = 15_000;

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(error);
  }
};

/** { days, exercises, requirements, now, log }, or null until it first loads. */
export let state = read(STATE);
export const save = () => write(STATE, state);

// Always read back from storage, so a second tab can't overwrite what the first one still has to send.
const outbox = () => read(OUTBOX) ?? [];

let changes = 0; // counts local changes, so an answer from before one is thrown away
let sending = null;
let timer;
let refreshAgain = false;

/** Queues a change. A newer PUT to the same path replaces the one still waiting. */
function queue(method, path, body = {}) {
  changes++;
  save();
  const box = outbox();
  const change = { key: crypto.randomUUID(), method, path, body };
  const waiting = method === "PUT" ? box.findIndex((other) => other.method === "PUT" && other.path === path) : -1;
  if (waiting < 0) box.push(change);
  else box[waiting] = change;
  write(OUTBOX, box);
  clearTimeout(timer);
  timer = setTimeout(flush, 600);
}

const numberOr = (value, valid) => {
  const number = Number(value);
  return value !== "" && value != null && valid(number) ? number : null;
};
export function sendSet(move, index) {
  const { id, w, r, note } = move.sets[index];
  queue("PUT", `/api/sets/${id}`, {
    exerciseId: move.id,
    position: index,
    weight: numberOr(w, (weight) => weight >= 0 && weight <= 5000),
    reps: numberOr(r, (reps) => Number.isInteger(reps) && reps > 0 && reps <= 1000),
    note,
    date: dayKey(new Date()),
  });
}
export const sendRemovedSet = (set) => queue("DELETE", `/api/sets/${set.id}`);
export const sendName = (move) => queue("PUT", `/api/exercises/${move.id}/name`, { name: move.name });
export const sendSkipped = (block) =>
  block.moves.forEach((move) => queue("PUT", `/api/exercises/${move.id}/skipped`, { skipped: block.skip }));

/** Closes the next workout. The one after it comes back from the server. */
export function closeWorkout(workout, how) {
  state.now = null;
  if (how === "finish") {
    workout.date ??= dayKey(new Date());
    state.log.unshift(workout);
  }
  queue("POST", `/api/workouts/${workout.id}/${how}`, { date: dayKey(new Date()) });
  refreshAgain = true;
}
export function reopenWorkout(workout) {
  state.log = state.log.filter(({ id }) => id !== workout.id);
  state.now = workout;
  queue("POST", `/api/workouts/${workout.id}/reopen`);
  refreshAgain = true;
}

// Access answers 401 instead of a redirect when it sees X-Requested-With.
const call = ({ method, path, body }) =>
  fetch(path, {
    method,
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

/** Sends everything waiting, in order. Returns true once nothing is left. */
export function flush() {
  clearTimeout(timer);
  sending ??= send().finally(() => (sending = null));
  return sending;
}
async function send() {
  let change;
  while ((change = outbox()[0])) {
    const response = await call(change).catch(() => null);
    if (!checkSignal(response)) return false;
    if (!response.ok) {
      console.warn("Change refused:", change, response.status);
      document.dispatchEvent(new CustomEvent("refused", { detail: (await response.json().catch(() => null))?.error }));
      refreshAgain = true;
    }
    // If it was edited while it was being sent, it has a new key and goes again.
    write(
      OUTBOX,
      outbox().filter(({ key }) => key !== change.key),
    );
  }
  if (refreshAgain && !busy()) setTimeout(refresh);
  return true;
}

/** Shows what's wrong, and returns false if the request should be tried again later. */
function checkSignal(response) {
  const ok = response && response.status !== 401 && response.status < 500;
  const sync = $("#sync");
  sync.hidden = ok;
  if (ok) return true;
  if (response?.status === 401) {
    sync.replaceChildren(
      h("span", {}, "You’ve been signed out."),
      h("button", { onclick: () => location.reload() }, "Sign in"),
    );
  } else {
    sync.replaceChildren(
      outbox().length
        ? "Can’t connect. Your changes are safe on this phone."
        : "Can’t connect. Showing your saved copy.",
    );
    timer = setTimeout(refresh, RETRY_AFTER);
  }
  return false;
}

// New data redraws the page, so it waits while someone is typing or answering a question.
const busy = () => Boolean(document.activeElement?.matches("input, textarea") || $("#sheet").open);

/** Gets the latest from the database, including anything Claude changed. */
export async function refresh() {
  if (!(await flush())) return;
  const before = changes;
  const response = await call({ method: "GET", path: "/api/state" }).catch(() => null);
  if (!checkSignal(response) || !response.ok) return;
  const fresh = await response.json().catch(() => null);
  if (!fresh) return;
  refreshAgain = changes !== before || busy();
  if (refreshAgain) return;
  // Boxes hold text, so blanks are empty text here and null in the database.
  for (const { blocks } of [...fresh.log, ...(fresh.now ? [fresh.now] : [])]) {
    for (const set of blocks.flatMap(({ moves }) => moves.flatMap(({ sets }) => sets))) {
      set.w = String(set.w ?? "");
      set.r = String(set.r ?? "");
    }
  }
  if (JSON.stringify(fresh) === JSON.stringify(state)) return;
  state = fresh;
  save();
  document.dispatchEvent(new Event("refreshed"));
}

document.addEventListener("focusout", () => setTimeout(() => refreshAgain && !busy() && refresh(), 400));
document.addEventListener("visibilitychange", () => (document.hidden ? flush() : refresh()));
addEventListener("online", refresh);
