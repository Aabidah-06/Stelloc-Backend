import "dotenv/config";

import { buildApp } from "./app.js";
import { ConfigurationError, readConfig } from "./config.js";

async function start(): Promise<void> {
  try {
    const config = readConfig();
    const app = buildApp(config);
    await app.listen({ host: config.HOST, port: config.PORT });
  } catch (error) {
    if (error instanceof ConfigurationError) {
      console.error(
        JSON.stringify({
          error: {
            code: "INVALID_CONFIGURATION",
            message: error.message,
            issues: error.issues,
          },
        }),
      );
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  }
}

void start();
