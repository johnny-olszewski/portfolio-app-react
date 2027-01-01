// Production entry point: identity comes from Cloudflare Access.
import { accessEmail, type AccessEnv } from "./access.ts";
import { createApp, type AppEnv } from "./app.ts";

export default createApp<AppEnv & AccessEnv>(accessEmail);
