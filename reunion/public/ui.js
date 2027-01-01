// Two small helpers so the page needs no framework or build step.

/** Create an element. Text is always inserted as text, never as HTML. */
export function h(tag, props, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false && value != null) element.setAttribute(name, value);
  }
  element.append(...children.flat().filter((child) => child !== false && child != null));
  return element;
}

/**
 * Open a modal. `content` gets { redraw, close } and returns the elements to show.
 * redraw(view, key) swaps in another view and focuses the element with that data-key, or the title.
 */
export function openModal(title, content) {
  const opener = document.activeElement?.dataset?.key;
  const heading = h("h2", { id: "modal-title", tabindex: "-1" }, title);
  const body = h("div", { class: "modal-body" });
  const dialog = h("dialog", { class: "modal", "aria-labelledby": "modal-title" });
  const cleanUp = () => {
    if (!dialog.isConnected) return;
    dialog.remove();
    document.querySelector(`#page [data-key="${opener}"]`)?.focus();
  };
  // The browser's close event arrives a little later, so tidy up now instead of waiting for it.
  const close = () => {
    dialog.close();
    cleanUp();
  };

  const redraw = (view, key) => {
    body.replaceChildren(...[view()].flat().filter((child) => child));
    ((key && body.querySelector(`[data-key="${key}"]`)) || heading).focus();
  };

  dialog.append(
    h("div", { class: "modal-head" }, heading, h("button", { class: "button", onclick: close }, "Close")),
    body,
  );
  dialog.addEventListener("click", (event) => event.target === dialog && close());
  dialog.addEventListener("close", cleanUp); // the Escape key
  document.body.append(dialog);
  dialog.showModal();
  redraw(() => content({ redraw, close }));
}
