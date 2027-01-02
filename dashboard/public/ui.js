// Small helpers for building the page.

const EASE = "cubic-bezier(.22,.8,.3,1)";

export const $ = (selector) => document.querySelector(selector);
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Creates an element. Text is always added as text, never as HTML. */
export function h(tag, props, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (key === "style")
      element.style.cssText = value; // the security policy blocks style attributes
    else if (value === true) element.setAttribute(key, "");
    else if (value !== false && value != null) element.setAttribute(key, value);
  }
  element.append(...children.flat(Infinity).filter((child) => child !== false && child != null));
  return element;
}

const ICONS = {
  check: "M4 12.5 9.5 18 20 6.5",
  back: "M15 5l-7 7 7 7",
  edit: "M4 20h4L19 9l-4-4L4 16v4M13 7l4 4",
  lift: "M8 12h8M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5",
};
export function icon(name) {
  const template = document.createElement("template");
  template.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  return template.content.firstChild;
}

export const animate = (element, frames, duration = 300) =>
  element.animate(frames, { duration: calm() ? 0 : duration, easing: EASE });

/** Opens or closes a piece of the page by growing its height, so nothing below it jumps. */
export function fold(element, open) {
  if (open) element.hidden = false;
  const frames = [
    { height: 0, opacity: 0 },
    { height: `${element.scrollHeight}px`, opacity: 1 },
  ];
  element.classList.add("fold");
  const done = () => {
    if (!open) element.hidden = true;
    element.classList.remove("fold");
  };
  return animate(element, open ? frames : frames.reverse()).finished.then(done, () => {});
}

// Undo puts back what was there before, so it goes away as soon as something else changes.
let toastTimer;
export const hideToast = () => $("#toast").classList.add("off");
document.addEventListener("input", hideToast);
export function toast(text, undo) {
  const onclick = () => {
    hideToast();
    undo();
  };
  $("#toast").replaceChildren(h("span", {}, text), undo ? h("button", { id: "undo", onclick }, "Undo") : "");
  $("#toast").classList.remove("off");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 6000);
}

export function openSheet(title, text, ...buttons) {
  $("#sheet").replaceChildren(h("h2", {}, title), h("p", { class: "soft" }, text), ...buttons);
  $("#sheet").showModal();
}
export function closeSheet(then) {
  const sheet = $("#sheet");
  sheet.classList.add("leaving");
  setTimeout(
    () => {
      sheet.classList.remove("leaving");
      sheet.close();
      then?.();
    },
    calm() ? 0 : 220,
  );
}
export const cancelButton = (text) => h("button", { class: "btn", id: "cancel", onclick: () => closeSheet() }, text);
$("#sheet").addEventListener("click", (event) => event.target === $("#sheet") && closeSheet());
$("#sheet").addEventListener("cancel", (event) => {
  event.preventDefault();
  closeSheet();
});

// Dates are "YYYY-MM-DD" in the phone's own time zone.
export const dayKey = (date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const toDate = (day) => (typeof day === "string" ? new Date(`${day}T12:00:00`) : day);
export const when = (day) =>
  toDate(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
export const shortDay = (day) => toDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
