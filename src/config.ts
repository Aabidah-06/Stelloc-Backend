import { z } from "zod";

export const STELLAR_MAINNET_PASSPHRASE =
  "Public Global Stellar Network ; September 2015";
export const STELLAR_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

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
  STELLOC_ALLOWED_ORIGINS: z.string().optional(),
  STELLOC_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).optional(),
  STELLOC_METRICS_TOKEN: z.string().min(32).optional(),
  STELLOC_ALERT_WEBHOOK_URL: z.string().url().optional(),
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
    if (
      parsed.data.NODE_ENV === "production" &&
      !parsed.data.STELLOC_ALLOWED_ORIGINS
    )
      throw new ConfigurationError([
        "STELLOC_ALLOWED_ORIGINS: is required in production to explicitly allow the deployed frontend",
      ]);
    if (
      parsed.data.NODE_ENV === "production" &&
      !parsed.data.STELLOC_METRICS_TOKEN
    )
      throw new ConfigurationError([
        "STELLOC_METRICS_TOKEN: is required in production to protect operational metrics",
      ]);
    if (
      parsed.data.NODE_ENV === "production" &&
      !parsed.data.STELLOC_ALERT_WEBHOOK_URL
    )
      throw new ConfigurationError([
        "STELLOC_ALERT_WEBHOOK_URL: is required in production for dependency incident delivery",
      ]);
    if (parsed.data.NODE_ENV === "production") {
      const rpcUrl = new URL(parsed.data.STELLAR_RPC_URL);
      const usesTestnetRpc = `${rpcUrl.hostname}${rpcUrl.pathname}`
        .toLowerCase()
        .includes("testnet");
      const issues: string[] = [];
      if (parsed.data.STELLAR_NETWORK_PASSPHRASE !== STELLAR_MAINNET_PASSPHRASE)
        issues.push(
          "STELLAR_NETWORK_PASSPHRASE: production requires the Stellar Mainnet passphrase",
        );
      if (usesTestnetRpc)
        issues.push(
          "STELLAR_RPC_URL: production must not use a Testnet RPC endpoint",
        );
      if (issues.length > 0) throw new ConfigurationError(issues);
    }
    return parsed.data;
  }

  throw new ConfigurationError(
    parsed.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    ),
  );
}
