import { httpApi } from "./api";
import { createCollabServer, type Logger } from "./server";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set.`);
    process.exit(1);
  }
  return value;
}

const logger: Logger = {
  info: (message, data) => console.log(JSON.stringify({ level: "info", message, ...data, time: new Date().toISOString() })),
  error: (message, data) => console.error(JSON.stringify({ level: "error", message, ...data, time: new Date().toISOString() })),
};

const secret = required("COLLAB_SECRET");
if (secret.length < 32) {
  console.error("COLLAB_SECRET must be at least 32 characters.");
  process.exit(1);
}
const port = Number(process.env.COLLAB_PORT ?? 1234);
const apiUrl = process.env.API_INTERNAL_URL ?? "http://localhost:8000";

const server = createCollabServer(httpApi(apiUrl, secret), { port, address: "0.0.0.0", logger });
await server.listen();
logger.info("collab_listening", { port, api: apiUrl });
