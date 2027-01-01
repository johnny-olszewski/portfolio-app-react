// Local entry point, used only by `npm run dev`. It fakes the signed-in user with a cookie and adds
// an email switcher to the page. Production builds from index.ts, so none of this is ever deployed.
import { createApp, type AppEnv } from "./app.ts";

const COOKIE = "dev_email";
const STRANGER = "stranger@example.com";

interface Person {
  email: string;
  family: string | null;
  is_admin: number;
}

async function loadPeople(env: AppEnv): Promise<Person[]> {
  const { results } = await env.DB.prepare("SELECT * FROM members ORDER BY is_admin DESC, family, email").all<Person>();
  return [...results, { email: STRANGER, family: null, is_admin: 0 }];
}

async function devEmail(request: Request, env: AppEnv): Promise<string | null> {
  const match = request.headers.get("Cookie")?.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) || null : (await loadPeople(env))[0].email;
}

const app = createApp<AppEnv>(devEmail);

function label({ email, family, is_admin }: Person) {
  const tags = [family, is_admin && "admin"].filter(Boolean);
  return `${email} (${tags.join(", ") || "not on the list"})`;
}

function switcher(people: Person[], current: string | null) {
  const choices = [...people.map((person) => [person.email, label(person)]), ["", "Signed out"]];
  const options = choices
    .map(([value, text]) => `<option value="${value}"${value === (current ?? "") ? " selected" : ""}>${text}</option>`)
    .join("");
  return `<form class="dev-switcher" action="/__dev/switch">
    <label>Local test, signed in as <select name="email">${options}</select></label>
    <noscript><button>Switch</button></noscript>
  </form>
  <link rel="stylesheet" href="/__dev/switcher.css"><script src="/__dev/switcher.js"></script>`;
}

const CSS = `.dev-switcher { position: fixed; bottom: 0; left: 0; right: 0; padding: 8px 12px; text-align: center;
  background: #2b1b4d; color: #fff; font: 14px system-ui, sans-serif; }
.dev-switcher select { font: inherit; max-width: 100%; padding: 4px; }
body { padding-bottom: 64px; }`;
const JS = `document.querySelector(".dev-switcher select").onchange = (event) => event.target.form.submit();`;

export default {
  async fetch(request: Request, env: AppEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/__dev/switcher.css") return new Response(CSS, { headers: { "Content-Type": "text/css" } });
    if (url.pathname === "/__dev/switcher.js") return new Response(JS, { headers: { "Content-Type": "text/javascript" } });
    if (url.pathname === "/__dev/switch") {
      const email = encodeURIComponent(url.searchParams.get("email") ?? "");
      return new Response(null, {
        status: 303,
        headers: { Location: "/", "Set-Cookie": `${COOKIE}=${email}; Path=/; HttpOnly; SameSite=Lax` },
      });
    }

    const response = await app.fetch(request, env);
    if (url.pathname !== "/") return response;

    const bar = switcher(await loadPeople(env), await devEmail(request, env));
    return new HTMLRewriter()
      .on("body", { element: (body) => void body.append(bar, { html: true }) })
      .transform(response);
  },
};
