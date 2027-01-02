// One workout, all on one page. The next workout and past ones share it, and both save as you edit.
import { go } from "./app.js";
import { backLabel, resetHome } from "./home.js";
import { findExercise, isLogged, lastTime, nextWeight, unitOf } from "./plan.js";
import { closeWorkout, reopenWorkout, sendName, sendRemovedSet, sendSet, sendSkipped, state } from "./store.js";
import { $, animate, cancelButton, closeSheet, dayKey, fold, h, icon, openSheet, toast, when } from "./ui.js";

const opened = {}; // which exercises are open, by workout id

export const pair = (weight, reps) => `${weight}\u00a0×\u00a0${reps}`;
const listSets = (sets) => sets.map(([weight, reps]) => pair(weight, reps)).join(", ");
const setsOf = (block) => block.moves.flatMap((move) => move.sets);
const isDone = (block) => block.skip || setsOf(block).every(isLogged);
const titleOf = (block) => block.moves.map((move) => move.name).join(" + ");
const isNow = (workout) => workout === state.now;
const unit = (move) => unitOf(move, state.exercises);

export function tally(workout) {
  const all = workout.blocks.filter((block) => !block.skip).flatMap(setsOf);
  return { all: all.length, done: all.filter(isLogged).length };
}

export function workoutPage(workout) {
  const now = isNow(workout);
  const { all, done } = tally(workout);
  opened[workout.id] ??= new Set(now ? [workout.blocks.findIndex((block) => !isDone(block))] : []);
  return [
    h(
      "header",
      { class: "top" },
      h(
        "div",
        { class: "wrap" },
        h("a", { href: "#home", id: "back" }, icon("back"), backLabel()),
        h("h1", {}, workout.name),
        h("span", { class: "num", id: "count" }, now ? `${done} of ${all}` : when(workout.date)),
      ),
      now && h("div", { class: "track" }, h("i", { id: "fill", style: `transform:scaleX(${all ? done / all : 0})` })),
    ),
    h(
      "div",
      { class: "wrap" },
      workout.blocks.map((block, index) => blockItem(workout, block, index)),
      now &&
        h(
          "div",
          { class: "end" },
          h(
            "button",
            { class: `btn${done === all ? " solid" : ""}`, id: "finish", onclick: () => finish(workout) },
            "Finish workout",
          ),
          h(
            "div",
            { class: "row" },
            h(
              "button",
              { class: "quiet", id: "skip-day", hidden: done > 0, onclick: () => close(workout, "skip") },
              "Skip this workout",
            ),
          ),
        ),
    ),
  ];
}

function dot(block) {
  const sets = setsOf(block);
  const done = sets.filter(isLogged).length;
  const full = !block.skip && done === sets.length;
  return h(
    "span",
    {
      class: `dot num${full ? " full" : ""}`,
      role: "img",
      "aria-label": full ? "Done" : `${done} of ${sets.length} sets done`,
    },
    full ? icon("check") : done && !block.skip ? String(done) : "",
  );
}

function summary(workout, block) {
  const [move] = block.moves;
  if (block.skip) return "Skipped";
  if (block.moves.length > 1) return `Superset, ${move.sets.length} rounds`;
  const logged = move.sets.filter(isLogged);
  if (logged.length && (isDone(block) || !isNow(workout))) return listSets(logged.map(({ w, r }) => [w, r]));
  if (!isNow(workout)) return "Not done";
  const weight = move.sets.find((set) => !isLogged(set))?.w;
  return `${move.sets.length} × ${move.lo} to ${move.hi}${weight ? `, ${weight} ${unit(move)}` : ""}`;
}

function blockItem(workout, block, index) {
  const open = opened[workout.id].has(index);
  const editable = block.moves.length === 1 && !block.skip;
  const panel = h("div", { class: "panel", id: `panel${index}`, hidden: !open }, inside(workout, block, index));
  const head = h(
    "div",
    { class: "head" },
    h(
      "button",
      {
        class: "toggle",
        id: `ex${index}`,
        "aria-expanded": String(open),
        onclick: () => setOpen(workout, index, panel.hidden),
      },
      dot(block),
      h("span", {}, h("b", {}, titleOf(block)), h("span", { class: "soft num sub" }, summary(workout, block))),
    ),
    editable && pencil(workout, block, index, 0, () => head),
  );
  const classes = ["item", open && "open", editable && "editable", block.skip && "skipped"].filter(Boolean).join(" ");
  return h("section", { class: classes, id: `item${index}` }, head, panel);
}

function setOpen(workout, index, open) {
  const item = $(`#item${index}`);
  if (!item) return Promise.resolve();
  opened[workout.id][open ? "add" : "delete"](index);
  item.classList.toggle("open", open);
  $(`#ex${index}`).setAttribute("aria-expanded", String(open));
  const done = fold($(`#panel${index}`), open);
  if (open) fitNotes($(`#panel${index}`));
  return done;
}

function inside(workout, block, index) {
  const button = (id, text, onclick) => h("button", { class: "quiet", id: `${id}${index}`, onclick }, text);
  if (block.skip) {
    return h(
      "div",
      {},
      button("unskip", "Do it after all", () => {
        setSkipped(block, false);
        redraw(workout, block, index);
        progress(workout);
      }),
    );
  }
  return h(
    "div",
    {},
    block.moves.map((move, slot) => moveSection(workout, block, index, move, slot)),
    h(
      "div",
      { class: "row" },
      button("add", "Add set", () => addSet(workout, block, index)),
      isNow(workout) && button("skip", "Skip exercise", () => skip(workout, block, index)),
    ),
  );
}

function moveSection(workout, block, index, move, slot) {
  const earlier = isNow(workout) ? state.log : state.log.slice(state.log.indexOf(workout) + 1);
  const last = lastTime(move, earlier);
  const part =
    block.moves.length > 1 &&
    h(
      "div",
      { class: "part" },
      h("b", {}, move.name),
      pencil(workout, block, index, slot, () => part),
    );
  return h(
    "div",
    { class: "move" },
    part,
    h(
      "p",
      { class: "last num" },
      part && [`${move.n} × ${move.lo} to ${move.hi}`, h("br")],
      last ? `Last time: ${listSets(last.sets)}${last.notes ? `. ${last.notes}` : ""}` : "No earlier log of this one.",
      move.name !== move.planned && [h("br"), `Planned: ${move.planned}`],
    ),
    h("div", { class: "cols" }, h("i"), h("span", {}, unit(move)), h("span", {}, "reps")),
    h(
      "ol",
      { id: `sets${index}-${slot}` },
      move.sets.map((_, number) => setRow(workout, block, index, slot, number)),
    ),
    h("p", { class: "err", id: `err${index}-${slot}`, role: "alert" }),
  );
}

/** Redraws one exercise. The rest of the page stays where it is. */
function redraw(workout, block, index) {
  const old = $(`#item${index}`);
  if (!old) return;
  const fresh = blockItem(workout, block, index);
  old.replaceWith(fresh);
  fitNotes(fresh);
  animate(fresh, [{ opacity: 0.25 }, { opacity: 1 }]);
}

/** The pencil turns the exercise title into a text field. */
function pencil(workout, block, index, slot, row) {
  const move = block.moves[slot];
  const edit = () => {
    let over = false;
    const end = (name) => {
      if (over) return;
      over = true;
      if (!name || name === move.name) return redraw(workout, block, index);
      const before = { name: move.name, weights: move.sets.map((set) => set.w) };
      rename(workout, move, name);
      redraw(workout, block, index);
      toast(`Changed from ${before.name}.`, () => {
        rename(workout, move, before.name, before.weights);
        redraw(workout, block, index);
      });
    };
    const input = h("input", {
      class: "edit",
      id: `name${index}-${slot}`,
      value: move.name,
      maxlength: 60,
      autocomplete: "off",
      autocapitalize: "sentences",
      enterkeyhint: "done",
      "aria-label": "Exercise name",
      onkeydown(event) {
        if (event.key === "Enter") input.blur();
        if (event.key === "Escape") end();
      },
      onblur: () => end(input.value.trim().replace(/\s+/g, " ")),
    });
    row().replaceChildren(input);
    input.focus();
    input.select();
  };
  return h(
    "button",
    { class: "pen", id: `edit${index}-${slot}`, "aria-label": `Change ${move.name}`, onclick: edit },
    icon("edit"),
  );
}

/** In the next workout, sets that aren't done yet get the new exercise's weight. */
function rename(workout, move, name, weights) {
  move.name = name;
  move.exerciseId = findExercise(name, state.exercises)?.id ?? null;
  sendName(move);
  if (!isNow(workout)) return;
  const planned = String(nextWeight(move, state.log, state.exercises) ?? "");
  move.sets.forEach((set, number) => {
    const weight = weights?.[number] ?? planned;
    if (isLogged(set) || set.w === weight) return;
    set.w = weight;
    sendSet(move, number);
  });
}

function setRow(workout, block, index, slot, number) {
  const move = block.moves[slot];
  const set = move.sets[number];
  const id = `s${index}-${slot}-${number}`;
  const label = `${move.name} set ${number + 1}`;

  const oninput = (key) => (event) => {
    set[key] = event.target.value.trim().replace(",", ".");
    // A new weight carries down to the sets that haven't been done.
    move.sets.forEach((later, position) => {
      if (key !== "w" || position <= number || later.r) return;
      later.w = set.w;
      $(`#s${index}-${slot}-${position}-w`).value = set.w;
      sendSet(move, position);
    });
    if (isNow(workout)) {
      const started = workout.blocks.flatMap(setsOf).some(isLogged);
      workout.date = started ? (workout.date ?? dayKey(new Date())) : null;
    }
    sendSet(move, number);
    progress(workout);
  };
  const problem = () => {
    if (!set.r || isLogged(set)) return "";
    return set.w !== "" && Number(set.w) >= 0
      ? "Reps need to be a whole number, like 8."
      : "Enter the weight for this set. Use 0 for bodyweight.";
  };
  const box = (key, name) =>
    h("input", {
      id: `${id}-${key}`,
      inputmode: key === "w" ? "decimal" : "numeric",
      autocomplete: "off",
      enterkeyhint: "done",
      maxlength: 6,
      "aria-label": `${label}, ${name}`,
      value: set[key],
      placeholder: key === "r" ? `${move.lo} to ${move.hi}` : "",
      oninput: oninput(key),
      onchange() {
        $(`#err${index}-${slot}`).textContent = problem();
        if (key === "r") openNext(workout, block, index);
      },
      onkeydown: (event) => event.key === "Enter" && event.target.blur(),
      onfocus: (event) => event.target.select(),
    });
  return h(
    "li",
    { class: `set${isLogged(set) ? " logged" : ""}`, id },
    h("span", { class: "dot num" }, String(number + 1)),
    box("w", unit(move)),
    box("r", "reps"),
    h(
      "textarea",
      {
        id: `${id}-note`,
        rows: 1,
        maxlength: 1000,
        placeholder: "Add a note",
        "aria-label": `${label}, note`,
        oninput(event) {
          set.note = event.target.value;
          sendSet(move, number);
          fitNote(event.target);
        },
      },
      set.note,
    ),
  );
}

/** When an exercise is complete, opens the next one below it. Nothing above moves. */
function openNext(workout, block, index) {
  if (!isNow(workout) || !isDone(block)) return;
  setTimeout(() => {
    if (!isNow(workout) || !$(`#item${index}`) || !isDone(block) || $("#sheet").open) return;
    if (document.activeElement.matches("input, textarea")) return;
    const next = workout.blocks.findIndex((other, position) => position > index && !isDone(other));
    if (next > 0 && !opened[workout.id].has(next)) setOpen(workout, next, true);
  }, 250);
}

function setSkipped(block, skipped) {
  block.skip = skipped;
  sendSkipped(block);
}
function skip(workout, block, index) {
  setSkipped(block, true);
  setOpen(workout, index, false).then(() => block.skip && redraw(workout, block, index));
  progress(workout);
  toast(`Skipped ${titleOf(block)}.`, () => {
    setSkipped(block, false);
    opened[workout.id].add(index);
    redraw(workout, block, index);
    progress(workout);
  });
}

/** Adds one set, or one round of a superset. */
function addSet(workout, block, index) {
  const added = block.moves.map((move, slot) => {
    const set = { id: crypto.randomUUID(), w: move.sets.at(-1)?.w ?? "", r: "", note: "" };
    move.sets.push(set);
    sendSet(move, move.sets.length - 1);
    const row = setRow(workout, block, index, slot, move.sets.length - 1);
    $(`#sets${index}-${slot}`).append(row);
    fold(row, true);
    return { move, set, row };
  });
  progress(workout);
  toast("Set added.", () => {
    for (const { move, set, row } of added) {
      move.sets.splice(move.sets.indexOf(set), 1);
      sendRemovedSet(set);
      fold(row, false).then(() => row.remove());
    }
    progress(workout);
  });
}

/** Updates counts in place. A full redraw would drop the keyboard while moving between boxes. */
function progress(workout) {
  const { all, done } = tally(workout);
  workout.blocks.forEach((block, index) => {
    const toggle = $(`#ex${index}`);
    if (!toggle) return;
    toggle.querySelector(".dot").replaceWith(dot(block));
    toggle.querySelector(".sub").textContent = summary(workout, block);
    block.moves.forEach((move, slot) =>
      move.sets.forEach((set, number) => $(`#s${index}-${slot}-${number}`)?.classList.toggle("logged", isLogged(set))),
    );
  });
  if (!isNow(workout) || !$("#fill")) return;
  $("#fill").style.transform = `scaleX(${all ? done / all : 0})`;
  $("#count").textContent = `${done} of ${all}`;
  $("#finish").classList.toggle("solid", done === all);
  $("#skip-day").hidden = done > 0;
}

function finish(workout) {
  const { all, done } = tally(workout);
  if (!done) {
    return openSheet(
      "Nothing logged yet",
      "Enter reps for at least one set, or skip this workout.",
      cancelButton("OK"),
    );
  }
  if (done === all) return close(workout, "finish");
  openSheet(
    all - done === 1 ? "1 set isn’t done" : `${all - done} sets aren’t done`,
    "You can still fill them in later from the calendar.",
    h(
      "button",
      { class: "btn solid", id: "finish-yes", onclick: () => closeSheet(() => close(workout, "finish")) },
      "Finish workout",
    ),
    cancelButton("Keep going"),
  );
}

function close(workout, how) {
  const { days } = state;
  const next = days[(days.findIndex(({ day }) => day === workout.day) + 1) % days.length].name;
  closeWorkout(workout, how);
  resetHome();
  go("#home");
  toast(`${how === "finish" ? "Workout saved." : `Skipped ${workout.name}.`} ${next} is next.`, () => {
    reopenWorkout(workout);
    go("#workout");
  });
}

const fitNote = (note) => {
  note.style.height = "44px";
  if (note.scrollHeight > 44) note.style.height = `${note.scrollHeight}px`;
};
export const fitNotes = (root) => root.querySelectorAll("textarea").forEach(fitNote);
