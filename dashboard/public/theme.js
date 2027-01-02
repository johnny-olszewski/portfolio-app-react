// Runs before the page is drawn, so it never flashes the wrong theme. Dawn in light mode, Midnight in dark mode.
const dark = matchMedia("(prefers-color-scheme: dark)");
const setTheme = () => (document.documentElement.dataset.style = dark.matches ? "midnight" : "dawn");
setTheme();
dark.addEventListener("change", setTheme);
