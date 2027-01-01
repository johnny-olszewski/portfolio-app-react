import { h, openModal } from "./ui.js";

const page = document.getElementById("page");
const REFRESH_MS = 10_000;

let state; // latest /api/state response
let picks = []; // the ranking in progress; survives closing the modal

// ---------- data ----------

async function api(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET",
      // The X-Requested-With header makes Access answer 401 when a sign-in expires, not redirect.
      headers: { "X-Requested-With": "XMLHttpRequest", ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn’t reach the site. Check your connection and try again.");
  }
  if (response.status === 401) throw new Error("Your sign-in has expired. Reload the page to sign in again.");
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "Something went wrong. Try again in a minute.");
  return data;
}

function setState(next) {
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;
  picks = picks.filter(optionById); // a place may have been taken off the site
  if (changed) render();
}

async function refresh() {
  try {
    setState(await api("/api/state"));
    document.querySelector(".notice")?.remove();
  } catch (error) {
    if (!state) return page.replaceChildren(h("p", { class: "loading", role: "alert" }, error.message));
    if (!document.querySelector(".notice")) page.prepend(h("p", { class: "notice", role: "status" }));
    document.querySelector(".notice").textContent = `${error.message} The tally below may be out of date.`;
  }
}

const optionById = (id) => state.options.find((option) => option.id === id);
const pointsFor = (index) => state.options.length - index;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const dollars = (amount) => `$${Math.round(amount).toLocaleString("en-US")}`;
const nights = ({ from, to }) => (new Date(to) - new Date(from)) / 86_400_000;

function scene(option) {
  const image = h("img", { src: `/scenes/${encodeURIComponent(option.id)}.svg`, alt: "" });
  // Places added in the database have no picture of their own.
  image.addEventListener("error", () => { image.src = "/scenes/other.svg"; }, { once: true });
  return image;
}

// ---------- page ----------

function render() {
  // Redrawing replaces the buttons, so put keyboard focus back where it was.
  const focusKey = document.activeElement?.dataset?.key;
  page.replaceChildren(...[header(), destinations(), requirements(), results(), dates(), notes()].filter(Boolean));
  if (focusKey) page.querySelector(`[data-key="${focusKey}"]`)?.focus();
}

function header() {
  const { me, myRanking } = state;
  let message;
  let action;
  if (myRanking) {
    message = "Your ranking is locked in. You can still update your dates and notes below.";
    action = h(
      "button",
      { class: "button done", "data-key": "vote", "aria-haspopup": "dialog", title: "See your ranking", onclick: openMyRanking },
      h("img", { src: "/check.svg", alt: "" }),
      `${me.family} family voted`,
    );
  } else if (me.family) {
    message = `Look through the ${state.options.length} places, then rank them for the ${me.family} family. Each family gets one vote.`;
    action = h("button", { class: "button primary", "data-key": "vote", onclick: openRanking }, "Rank and vote");
  } else {
    message = "You’re signed in as an admin without a family, so you can follow along but not vote.";
  }
  return h(
    "header",
    { class: "intro" },
    h("h1", {}, "Where should the family reunion be?"),
    h(
      "div",
      { class: "intro-side" },
      h("p", {}, message),
      h(
        "div",
        { class: "actions" },
        action,
        me.isAdmin && h("button", { class: "button", "data-key": "admin", onclick: openAdmin }, "Manage votes"),
      ),
    ),
  );
}

function destinations() {
  return h(
    "ul",
    { class: "destinations", "aria-label": "Trip options" },
    state.options.map((option) =>
      h(
        "li",
        {},
        h(
          "button",
          { class: "destination", "data-key": option.id, "aria-haspopup": "dialog", onclick: () => openDetails(option) },
          h("span", { class: "scene" }, scene(option)),
          h(
            "span",
            { class: "caption" },
            h("strong", {}, option.name),
            h("span", {}, option.stay),
            option.listings.length > 0 && h("span", { class: "from" }, priceFrom(option)),
            h("span", { class: "more" }, "See details"),
          ),
        ),
      ),
    ),
  );
}

function priceFrom({ listings: [house] }) {
  return `From ${dollars(house.price)} for ${plural(nights(house), "night")}`;
}

function requirements() {
  if (!state.requirements.length) return null;
  return h(
    "section",
    { class: "shared first", "aria-labelledby": "requirements-title" },
    h("div", {}, h("h2", { id: "requirements-title" }, "What we need"), h("p", {}, "How we picked the places and houses on this page.")),
    h("ul", { class: "requirements" }, state.requirements.map((text) => h("li", {}, text))),
  );
}

function results() {
  const { options, points, families, votesIn } = state;
  const most = families.length * options.length;
  const standings = [...options].sort((a, b) => points[b.id] - points[a.id]);

  return h(
    "section",
    { class: "results", "aria-labelledby": "results-title" },
    h(
      "div",
      {},
      h("h2", { id: "results-title" }, votesIn === families.length ? "Final tally" : "Tally so far"),
      h("p", { class: "count" }, votesIn === 1 ? "1 family voted" : `${votesIn} families voted`),
      h("p", { class: "fine" }, `First choice earns ${plural(options.length, "point")}, and each place after that earns one less.`),
    ),
    h(
      "ol",
      { class: "standings" },
      standings.map((option) => {
        const fill = h("span", { class: "fill" });
        fill.style.width = `${(points[option.id] / most) * 100}%`;
        return h(
          "li",
          {},
          h("span", { class: "place" }, option.name),
          h("span", { class: "points" }, plural(points[option.id], "point")),
          h("span", { class: "track", "aria-hidden": "true" }, fill),
        );
      }),
    ),
  );
}

const myInfo = () => state.families.find((family) => family.name === state.me.family);

/** A section listing something from every family, with a button to edit your own. */
function familySection({ key, title, intro, show, filled, noun, edit }) {
  return h(
    "section",
    { class: "shared", "aria-labelledby": `${key}-title` },
    h(
      "div",
      {},
      h("h2", { id: `${key}-title` }, title),
      h("p", {}, intro),
      state.me.family &&
        h("button", { class: "button", "data-key": key, "aria-haspopup": "dialog", onclick: edit }, `${filled(myInfo()) ? "Edit" : "Add"} your ${noun}`),
    ),
    h(
      "dl",
      { class: "families" },
      state.families.map((family) =>
        h("div", {}, h("dt", {}, family.name), h("dd", {}, filled(family) ? show(family) : h("span", { class: "waiting" }, "Nothing added yet"))),
      ),
    ),
  );
}

function dates() {
  return familySection({
    key: "dates",
    title: "Availability",
    intro: "When each family could make the trip.",
    noun: "dates",
    filled: (family) => family.dates.length > 0,
    show: (family) => h("ul", {}, family.dates.map((range) => h("li", {}, formatRange(range)))),
    edit: openDates,
  });
}

function notes() {
  return familySection({
    key: "notes",
    title: "Other notes",
    intro: "Anything else that matters for planning, such as budget, room needs or allergies.",
    noun: "notes",
    filled: (family) => family.notes !== "",
    show: (family) => h("p", { class: "note" }, family.notes),
    edit: openNotes,
  });
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const formatRange = ({ from, to }, format = dateFormat) => format.formatRange(new Date(from), new Date(to));

// ---------- modals ----------

function openDetails(option) {
  const list = (title, items) => h("div", {}, h("h3", {}, title), h("ul", {}, items.map((item) => h("li", {}, item))));
  const fact = (term, value) => value && h("div", {}, h("dt", {}, term), h("dd", {}, value));
  openModal(option.name, () => [
    h("div", { class: "scene wide" }, scene(option)),
    h("p", { class: "lead" }, option.stay),
    h("dl", { class: "facts" }, fact("Fly into", option.flyInto), fact("Then drive", option.drive), fact("Weather", option.weather), fact("Price", option.listings.length > 0 && priceFrom(option))),
    option.note && h("p", {}, option.note),
    h("div", { class: "lists" }, list("For the kids", option.kids), list("For the adults", option.adults)),
    houses(option),
    priceComparison(option),
  ]);
}

/** Example houses for a place, cheapest first. */
function houses({ listings }) {
  return h(
    "section",
    { class: "houses", "aria-labelledby": "houses-title" },
    h("h3", { id: "houses-title" }, "Houses that fit"),
    listings.length
      ? h(
          "ul",
          {},
          listings.map((listing) =>
            h(
              "li",
              {},
              h("a", { href: listing.url, target: "_blank", rel: "noopener noreferrer" }, listing.name),
              h("span", {}, [dollars(listing.price), plural(listing.bedrooms, "bedroom"), listing.rating].filter(Boolean).join(", ")),
            ),
          ),
        )
      : h("p", {}, "No example houses yet."),
    listings.length > 0 && h("p", { class: "fine" }, "Links open in a new tab."),
  );
}

/** The cheapest house in every place, with the open place highlighted. */
function priceComparison(current) {
  const cheapest = state.options
    .filter((option) => option.listings.length)
    .map((option) => ({ option, house: option.listings[0] }))
    .sort((a, b) => a.house.price - b.house.price);
  if (!cheapest.length) return null;
  const checked = cheapest.map(({ house }) => house.checkedOn).sort()[0];
  return h(
    "section",
    { class: "prices", "aria-labelledby": "prices-title" },
    h("h3", { id: "prices-title" }, "How the prices compare"),
    h(
      "table",
      {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Place"), h("th", { scope: "col" }, "Per night"), h("th", { scope: "col" }, "Whole stay"))),
      h(
        "tbody",
        {},
        cheapest.map(({ option, house }) =>
          h(
            "tr",
            { class: option === current && "current", "aria-current": option === current && "true" },
            h("th", { scope: "row" }, option.name, h("span", {}, formatRange(house, shortDateFormat))),
            h("td", {}, dollars(house.price / nights(house))),
            h("td", {}, dollars(house.price)),
          ),
        ),
      ),
    ),
    h(
      "p",
      { class: "fine" },
      `The cheapest house listed for each place, for the whole house on the dates shown. Fees are included; taxes may be extra. Prices were checked ${dateFormat.format(new Date(checked))} and can change.`,
    ),
  );
}

function rankedList(ids) {
  return h(
    "ol",
    { class: "ranked" },
    ids.map((id, index) =>
      h("li", {}, h("span", { class: "badge on", "aria-hidden": "true" }, index + 1), h("strong", {}, optionById(id).name), h("span", {}, plural(pointsFor(index), "point"))),
    ),
  );
}

function openMyRanking() {
  openModal(`The ${state.me.family} family’s ranking`, () => [
    rankedList(state.myRanking),
    h("p", {}, "This vote is locked. If it needs to change, ask an admin to reset it."),
  ]);
}

function openRanking() {
  openModal(`Rank for the ${state.me.family} family`, ({ redraw, close }) => {
    const choose = () => {
      const left = state.options.length - picks.length;
      const toggle = (id) => {
        picks = picks.includes(id) ? picks.filter((pick) => pick !== id) : [...picks, id];
        redraw(choose, `pick-${id}`);
      };
      return [
        h("p", {}, "Tap the places in order, favorite first. Tap one again to take it out."),
        h(
          "ul",
          { class: "picker" },
          state.options.map((option) => {
            const index = picks.indexOf(option.id);
            const picked = index >= 0;
            return h(
              "li",
              {},
              h(
                "button",
                { class: "pick", "data-key": `pick-${option.id}`, "aria-pressed": String(picked), onclick: () => toggle(option.id) },
                h("span", { class: picked ? "badge on" : "badge" }, picked ? index + 1 : ""),
                h("span", { class: "thumb" }, scene(option)),
                h("span", { class: "pick-name" }, h("strong", {}, option.name), h("span", {}, option.stay)),
              ),
            );
          }),
        ),
        h(
          "div",
          { class: "modal-actions" },
          h("p", { role: "status" }, left ? `${left} left to rank` : "All ranked"),
          h("button", { class: "button", "data-key": "clear", disabled: !picks.length, onclick: () => { picks = []; redraw(choose); } }, "Start over"),
          h("button", { class: "button primary", "data-key": "review", disabled: left > 0, onclick: () => redraw(review) }, "Review vote"),
        ),
      ];
    };

    const review = () => {
      const error = h("p", { class: "error", role: "alert" });
      const submit = h("button", { class: "button primary", onclick: send }, "Submit vote");
      async function send() {
        submit.disabled = true;
        submit.textContent = "Submitting…";
        error.textContent = "";
        try {
          const next = await api("/api/vote", { ranking: picks });
          picks = [];
          close();
          setState(next);
        } catch (problem) {
          error.textContent = problem.message;
          submit.disabled = false;
          submit.textContent = "Submit vote";
          refresh(); // someone else in the family may have just voted
        }
      }
      return [
        rankedList(picks),
        h("p", {}, "This is your family’s one vote. Once you submit it, only an admin can undo it."),
        error,
        h("div", { class: "modal-actions" }, h("button", { class: "button", onclick: () => redraw(choose) }, "Change order"), submit),
      ];
    };

    return choose();
  });
}

/** A form in a modal. `values` returns what to post; it can throw an Error to show a problem. */
function openForm(title, path, fields, values) {
  openModal(title, ({ close }) => {
    const error = h("p", { class: "error", role: "alert" });
    const save = h("button", { class: "button primary" }, "Save");
    async function submit(event) {
      event.preventDefault();
      error.textContent = "";
      save.disabled = true;
      try {
        const next = await api(path, values());
        close();
        setState(next);
      } catch (problem) {
        error.textContent = problem.message;
        save.disabled = false;
      }
    }
    return h("form", { class: "modal-form", novalidate: true, onsubmit: submit }, fields, error, h("div", { class: "modal-actions" }, save));
  });
}

function openDates() {
  const rows = h("ul", { class: "date-rows" });
  const addRow = ({ from, to } = {}) => {
    const start = h("input", { type: "date", value: from });
    const end = h("input", { type: "date", value: to, min: from });
    // Start the end date's calendar at the chosen start.
    start.addEventListener("change", () => { end.min = start.value; });
    const row = h(
      "li",
      {},
      h("label", {}, "From", start),
      h("label", {}, "To", end),
      h("button", { type: "button", class: "button", "aria-label": "Remove these dates", onclick: () => { row.remove(); add.focus(); } }, "Remove"),
    );
    rows.append(row);
    return start;
  };
  const add = h("button", { type: "button", class: "button add", onclick: () => addRow().focus() }, "Add more dates");
  const saved = myInfo().dates;
  (saved.length ? saved : [{}]).forEach(addRow);

  openForm(
    `When can the ${state.me.family} family go?`,
    "/api/dates",
    [h("p", {}, "Add every stretch of dates that could work. Everyone can see these, and you can change them any time."), rows, add],
    () => {
      const ranges = [...rows.children]
        .map((row) => row.querySelectorAll("input"))
        .map(([start, end]) => ({ from: start.value, to: end.value, incomplete: start.validity.badInput || end.validity.badInput }))
        .filter((range) => range.from || range.to || range.incomplete);
      if (ranges.some(({ from, to }) => !from || !to)) throw new Error("Fill in both a start and an end date.");
      if (ranges.some(({ from, to }) => to < from)) throw new Error("The end date can’t be before the start date.");
      return { dates: ranges.map(({ from, to }) => ({ from, to })) };
    },
  );
}

function openNotes() {
  const input = h("textarea", { rows: 6, maxlength: 1000 }, myInfo().notes);
  openForm(
    `Notes from the ${state.me.family} family`,
    "/api/notes",
    [h("label", {}, "Everyone can see these, and you can change them any time.", input)],
    () => ({ notes: input.value }),
  );
}

function openAdmin() {
  openModal("Manage votes", ({ redraw }) => {
    const draw = (confirming, problem) => () => [
      h("p", {}, "Resetting a vote deletes that family’s ranking so they can vote again."),
      h(
        "ul",
        { class: "admin-list" },
        state.families.map(({ name }) =>
          h(
            "li",
            {},
            h("strong", {}, name),
            !state.votedFamilies.includes(name)
              ? h("span", { class: "waiting" }, "Not voted yet")
              : confirming === name
                ? h(
                    "span",
                    { class: "confirm" },
                    h("button", { class: "button", onclick: () => redraw(draw(), `reset-${name}`) }, "Keep"),
                    h("button", { class: "button danger", "data-key": "confirm", onclick: (event) => reset(name, event.target) }, `Delete ${name} vote`),
                  )
                : h("button", { class: "button", "data-key": `reset-${name}`, "aria-label": `Reset ${name} vote`, onclick: () => redraw(draw(name), "confirm") }, "Reset"),
          ),
        ),
      ),
      h("p", { class: "error", role: "alert" }, problem),
    ];
    async function reset(family, button) {
      button.disabled = true;
      try {
        setState(await api("/api/admin/reset", { family }));
        redraw(draw());
      } catch (problem) {
        redraw(draw(family, problem.message), "confirm");
      }
    }
    return draw()();
  });
}

// ---------- start ----------

refresh();
setInterval(() => document.visibilityState === "visible" && refresh(), REFRESH_MS);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
