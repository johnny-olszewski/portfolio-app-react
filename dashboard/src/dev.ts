// Local entry point, used only by `npm run dev`. Everyone is signed in. Production builds from index.ts.
import { createApp, type AppEnv } from "./app.ts";

export default createApp<AppEnv>(async () => "me@example.com");
