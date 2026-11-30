import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  STELLAR_RPC_URL: z.string().url(),
  STELLAR_NETWORK_PASSPHRASE: z.string().min(1),
  STELLOC_VAULT_CONTRACT_ID: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/, "must be a Stellar contract ID"),
  STELLOC_EVENT_START_LEDGER: z.coerce.number().int().min(1).default(1),
  DATABASE_URL: z.string().url().optional(),
  STELLOC_ACCESS_TOKENS: z.string().min(2).optional(),
});

export type AppConfig = z.infer<typeof environmentSchema>;

export class ConfigurationError extends Error {
  public constructor(public readonly issues: string[]) {
    super("Invalid application configuration");
    this.name = "ConfigurationError";
  }
}

export function readConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const parsed = environmentSchema.safeParse(environment);
  if (parsed.success) {
    if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
      throw new ConfigurationError([
        "DATABASE_URL: is required in production for durable audit and authorization records",
      ]);
    }
    if (
      parsed.data.NODE_ENV === "production" &&
      !parsed.data.STELLOC_ACCESS_TOKENS
    )
      throw new ConfigurationError([
        "STELLOC_ACCESS_TOKENS: is required in production for authenticated API access",
      ]);
    return parsed.data;
  }

  throw new ConfigurationError(
    parsed.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    ),
  );
}
