import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { z } from "zod";
import { finishTrace, startTrace, traceparent, type TraceContext, type TraceExporter } from "./tracing.js";
import { AccessControl, AccessControlError } from "./access-control.js";
import { OrganizationAdministrationService } from "./organization-administration.js";
import { OrganizationError, memberRoles } from "./organizations.js";

import {
  ApprovalAuthorizationService,
  isApprovalAuthorizationError,
} from "./approval-authorization.js";
import type { AppConfig } from "./config.js";
import { OperationalMonitor } from "./operations.js";
import { publicMainnetRelease } from "./mainnet-release.js";
import { publicReleasePolicy } from "./release-policy.js";
import {
  VaultTransactionError,
  VaultTransactionService,
  type VaultTransactionRequest,
} from "./vault-transaction-service.js";
import { VaultAuditIndexer, type VaultAuditStore } from "./vault-audit.js";
import {
  WalletTransactionSubmissionError,
  WalletTransactionSubmissionService,
} from "./wallet-transaction-submission.js";

const paymentApprovalAuthorizationSchema = z.object({
  organizationId: z.string().uuid(),
  vaultContractId: z.string().min(1),
  allocationId: z.string().regex(/^\d+$/),
  requesterMemberId: z.string().uuid(),
  approverMemberId: z.string().uuid(),
});

const positiveInteger = z.string().regex(/^\d+$/);
const positiveAmount = z.string().regex(/^[1-9]\d*$/);
const stellarAddress = z.string().min(1);
const signedTransactionSchema = z
  .object({ signedTransactionXdr: z.string().min(1).max(100_000) })
  .strict();
const idempotencyKeySchema = z.string().uuid();
const transactionHashSchema = z.string().regex(/^[a-f0-9]{64}$/i);
const memberSchema = z
  .object({
    id: z.string().uuid(),
    stellarAddress: stellarAddress,
    displayName: z.string().min(1).max(160),
  })
  .strict();
const roleSchema = z
  .object({ memberId: z.string().uuid(), role: z.enum(memberRoles) })
  .strict();
const authoritySchema = z
  .object({
    memberId: z.string().uuid(),
    vaultContractId: z.string().min(1),
    allocationId: positiveInteger,
  })
  .strict();
const vaultTransactionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("create-allocation"),
      sourceAccount: stellarAddress,
      allocationId: positiveInteger,
      owner: stellarAddress,
      approver: stellarAddress,
      token: stellarAddress,
      perPaymentLimit: positiveAmount,
      expiresAtLedger: z.number().int().min(0).max(4_294_967_295),
      allowedRecipients: z.array(stellarAddress),
    })
    .strict(),
  z
    .object({
      action: z.literal("deposit"),
      sourceAccount: stellarAddress,
      allocationId: positiveInteger,
      from: stellarAddress,
      amount: positiveAmount,
    })
    .strict(),
  z
    .object({
      action: z.literal("request-payment"),
      sourceAccount: stellarAddress,
      allocationId: positiveInteger,
      recipient: stellarAddress,
      amount: positiveAmount,
      referenceHex: z.string().regex(/^[a-fA-F0-9]{64}$/),
    })
    .strict(),
  z
    .object({
      action: z.literal("approve-payment"),
      sourceAccount: stellarAddress,
      paymentId: positiveInteger,
    })
    .strict(),
  z
    .object({
      action: z.literal("execute-payment"),
      sourceAccount: stellarAddress,
      paymentId: positiveInteger,
    })
    .strict(),
]);

export interface AppDependencies {
  approvalAuthorization?: ApprovalAuthorizationService;
  vaultTransactions?: VaultTransactionService;
  walletTransactionSubmission?: WalletTransactionSubmissionService;
  vaultAuditIndexer?: VaultAuditIndexer;
  vaultAuditStore?: VaultAuditStore;
  accessControl?: AccessControl;
  organizationAdministration?: OrganizationAdministrationService;
  readiness?: () => Promise<void>;
  operationalMonitor?: OperationalMonitor;
  traceExporter?: TraceExporter;
}

export function buildApp(
  config: AppConfig,
  dependencies: AppDependencies = {},
): FastifyInstance {
  const app = Fastify({
    bodyLimit: 100_000,
    trustProxy: config.STELLOC_TRUST_PROXY_HOPS ?? false,
    logger: {
      level: config.LOG_LEVEL,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.x-stelloc-organization-id",
          "req.headers.idempotency-key",
          "req.body.signedTransactionXdr",
          "req.body.token",
          "req.body.secret",
          "req.body.secretKey",
          "req.body.privateKey",
        ],
        remove: true,
      },
    },
  });
  const allowedOrigins = new Set(
    (config.STELLOC_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
  const rateWindows = new Map<string, { count: number; startedAt: number }>();
  const requestStarted = new WeakMap<FastifyRequest, number>();
  const traces = new WeakMap<FastifyRequest, TraceContext>();
  const operationalMonitor =
    dependencies.operationalMonitor ?? new OperationalMonitor();
  app.addHook("onRequest", async (request, reply) => {
    requestStarted.set(request, performance.now());
    const traceHeader = request.headers.traceparent;
    const trace = startTrace(typeof traceHeader === "string" ? traceHeader : undefined);
    traces.set(request, trace);
    reply.header("traceparent", traceparent(trace));
    reply.header("X-Request-Id", request.id);
    reply.header("Cache-Control", "no-store");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (config.NODE_ENV === "production")
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    reply.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'",
    );
    if (config.NODE_ENV === "production" && request.url.startsWith("/v1/") && request.protocol !== "https")
      return reply.status(426).send({ error: { code: "HTTPS_REQUIRED", message: "Use HTTPS", requestId: request.id } });
    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      void operationalMonitor.recordAbuse("blocked_origin");
      return reply.status(403).send({
        error: {
          code: "ORIGIN_FORBIDDEN",
          message: "Origin is not allowed",
          requestId: request.id,
        },
      });
    }
    if (origin)
      reply
        .header("Access-Control-Allow-Origin", origin)
        .header("Vary", "Origin");
    if (request.method === "OPTIONS" && request.url.startsWith("/v1/"))
      return reply
        .status(204)
        .header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        .header(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, Idempotency-Key, X-Stelloc-Organization-Id",
        )
        .header("Access-Control-Max-Age", "600")
        .send();
    if (!request.url.startsWith("/v1/")) return;
    const now = Date.now();
    if (rateWindows.size >= 10_000) {
      for (const [ip, item] of rateWindows) {
        if (now - item.startedAt >= 60_000) rateWindows.delete(ip);
      }
      if (rateWindows.size >= 10_000) {
        const oldest = rateWindows.keys().next().value;
        if (oldest !== undefined) rateWindows.delete(oldest);
      }
    }
    const current = rateWindows.get(request.ip);
    const window =
      !current || now - current.startedAt >= 60_000
        ? { count: 0, startedAt: now }
        : current;
    window.count += 1;
    rateWindows.set(request.ip, window);
    if (window.count > (config.STELLOC_RATE_LIMIT_MAX ?? 120)) {
      void operationalMonitor.recordAbuse("rate_limit");
      return reply
        .status(429)
        .header("Retry-After", "60")
        .send({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests",
            requestId: request.id,
          },
        });
    }
  });
  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions.url ?? "unmatched";
    operationalMonitor.recordHttpResponse(request.method, route, reply.statusCode);
    operationalMonitor.recordHttpLatency(request.method, route, performance.now() - (requestStarted.get(request) ?? performance.now()));
    const trace = traces.get(request);
    if (trace && dependencies.traceExporter)
      void dependencies.traceExporter(finishTrace(trace, request.method, route, reply.statusCode, request.id))
        .catch(() => request.log.warn("OTLP trace export unavailable"));
  });
  const accessControl = dependencies.accessControl;
  if (accessControl)
    app.addHook("onRequest", async (request, reply) => {
      if (!request.url.startsWith("/v1/")) return;
      try {
        accessControl.authenticate(
          request.headers.authorization,
          request.headers["x-stelloc-organization-id"] as string | undefined,
        );
      } catch (error) {
        if (error instanceof AccessControlError)
          return reply
            .status(error.code === "TENANT_SCOPE_FORBIDDEN" ? 403 : 401)
            .send({
              error: {
                code: error.code,
                message: error.message,
                requestId: request.id,
              },
            });
        throw error;
      }
    });

  app.get("/health", async () => ({
    status: "ok",
    service: "stelloc-backend",
    ...(config.NODE_ENV === "production" ? {} : { environment: config.NODE_ENV }),
  }));
  app.get("/policy", async () =>
    publicReleasePolicy(
      config.STELLOC_NETWORK_MODE,
      config.STELLOC_RELEASE_POLICY_JSON,
    ),
  );
  app.get("/release", async () =>
    publicMainnetRelease(config.STELLOC_MAINNET_RELEASE_JSON),
  );
  app.get("/ready", async (_request, reply) => {
    try {
      await dependencies.readiness?.();
      return { status: "ready", service: "stelloc-backend" };
    } catch (error) {
      await operationalMonitor.recordDependencyFailure(
        "database",
        "readiness",
        error,
      );
      return reply.status(503).send({
        status: "not_ready",
        service: "stelloc-backend",
      });
    }
  });
  app.get("/metrics", async (request, reply) => {
    const expectedToken = config.STELLOC_METRICS_TOKEN;
    if (
      expectedToken &&
      request.headers.authorization !== `Bearer ${expectedToken}`
    )
      return reply.status(401).send({
        error: {
          code: "METRICS_AUTHENTICATION_REQUIRED",
          message: "A valid metrics bearer token is required",
          requestId: request.id,
        },
      });
    return reply
      .type("text/plain; version=0.0.4; charset=utf-8")
      .send(operationalMonitor.renderPrometheus());
  });
  const admin = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!accessControl || !dependencies.organizationAdministration)
      return undefined;
    try {
      return accessControl.authenticate(
        request.headers.authorization,
        request.headers["x-stelloc-organization-id"] as string | undefined,
      );
    } catch (error) {
      if (error instanceof AccessControlError) {
        reply.status(401).send({
          error: {
            code: error.code,
            message: error.message,
            requestId: request.id,
          },
        });
        return undefined;
      }
      throw error;
    }
  };
  app.post("/v1/organization/members", async (request, reply) => {
    const input = memberSchema.safeParse(request.body);
    const principal = await admin(request, reply);
    if (!principal) return;
    if (!input.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Member input is invalid",
          requestId: request.id,
        },
      });
    try {
      await dependencies.organizationAdministration!.addMember(
        principal,
        input.data,
      );
      return reply.status(201).send({ member: input.data });
    } catch (error) {
      return organizationError(error, request.id, reply);
    }
  });
  app.post("/v1/organization/roles", async (request, reply) => {
    const input = roleSchema.safeParse(request.body);
    const principal = await admin(request, reply);
    if (!principal) return;
    if (!input.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Role input is invalid",
          requestId: request.id,
        },
      });
    try {
      await dependencies.organizationAdministration!.grantRole(
        principal,
        input.data.memberId,
        input.data.role,
      );
      return reply.status(201).send({ granted: true });
    } catch (error) {
      return organizationError(error, request.id, reply);
    }
  });
  app.post("/v1/organization/approval-authorities", async (request, reply) => {
    const input = authoritySchema.safeParse(request.body);
    const principal = await admin(request, reply);
    if (!principal) return;
    if (!input.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Approval authority input is invalid",
          requestId: request.id,
        },
      });
    try {
      await dependencies.organizationAdministration!.createAuthority(
        principal,
        input.data,
      );
      return reply.status(201).send({ created: true });
    } catch (error) {
      return organizationError(error, request.id, reply);
    }
  });
  app.delete(
    "/v1/organization/approval-authorities/:id",
    async (request, reply) => {
      const id = z.object({ id: z.string().uuid() }).safeParse(request.params);
      const principal = await admin(request, reply);
      if (!principal) return;
      if (!id.success)
        return reply.status(400).send({
          error: {
            code: "INVALID_REQUEST",
            message: "Authority ID is invalid",
            requestId: request.id,
          },
        });
      try {
        await dependencies.organizationAdministration!.revokeAuthority(
          principal,
          id.data.id,
        );
        return reply.status(204).send();
      } catch (error) {
        return organizationError(error, request.id, reply);
      }
    },
  );

  app.post("/v1/payment-approvals/authorize", async (request, reply) => {
    const parsed = paymentApprovalAuthorizationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Payment approval authorization input is invalid",
          requestId: request.id,
        },
      });
    }
    if (!dependencies.approvalAuthorization) {
      return reply.status(503).send({
        error: {
          code: "AUTHORIZATION_UNAVAILABLE",
          message: "Approval authorization is not configured",
          requestId: request.id,
        },
      });
    }

    try {
      await dependencies.approvalAuthorization.authorizePaymentApproval(
        parsed.data,
      );
      return { authorized: true };
    } catch (error) {
      if (isApprovalAuthorizationError(error)) {
        return reply.status(403).send({
          error: {
            code: error.code,
            message: error.message,
            requestId: request.id,
          },
        });
      }
      throw error;
    }
  });

  app.post("/v1/vault/transactions", async (request, reply) => {
    const parsed = vaultTransactionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Vault transaction input is invalid",
          requestId: request.id,
        },
      });
    }
    if (!dependencies.vaultTransactions) {
      return reply.status(503).send({
        error: {
          code: "VAULT_TRANSACTIONS_UNAVAILABLE",
          message: "Vault transaction preparation is not configured",
          requestId: request.id,
        },
      });
    }

    try {
      return await dependencies.vaultTransactions.prepare(
        parsed.data as VaultTransactionRequest,
      );
    } catch (error) {
      if (error instanceof VaultTransactionError) {
        return reply.status(error.statusCode).send({
          error: {
            code: error.code,
            message: error.message,
            requestId: request.id,
          },
        });
      }
      throw error;
    }
  });

  app.post("/v1/vault/transactions/submit", async (request, reply) => {
    const parsed = signedTransactionSchema.safeParse(request.body);
    const idempotencyKey = idempotencyKeySchema.safeParse(
      request.headers["idempotency-key"],
    );
    if (!parsed.success || !idempotencyKey.success) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message:
            "A signed transaction XDR and UUID Idempotency-Key header are required",
          requestId: request.id,
        },
      });
    }
    if (!dependencies.walletTransactionSubmission) {
      return reply.status(503).send({
        error: {
          code: "TRANSACTION_SUBMISSION_UNAVAILABLE",
          message: "Wallet transaction submission is not configured",
          requestId: request.id,
        },
      });
    }
    try {
      const result = await dependencies.walletTransactionSubmission.submit(
        parsed.data.signedTransactionXdr,
        idempotencyKey.data,
      );
      operationalMonitor.recordTransactionState(result.confirmationState);
      request.log.info({ requestId: request.id, transactionHash: result.transactionHash, state: result.confirmationState }, "Wallet transaction processed");
      return result;
    } catch (error) {
      if (error instanceof WalletTransactionSubmissionError) {
        return reply.status(error.statusCode).send({
          error: {
            code: error.code,
            message: error.message,
            requestId: request.id,
          },
        });
      }
      throw error;
    }
  });

  app.get(
    "/v1/vault/transactions/:transactionHash/status",
    async (request, reply) => {
      const parsed = z
        .object({ transactionHash: transactionHashSchema })
        .safeParse(request.params);
      if (!parsed.success) {
        return reply.status(400).send({
          error: {
            code: "INVALID_REQUEST",
            message: "transactionHash must be a 64-character hash",
            requestId: request.id,
          },
        });
      }
      if (!dependencies.walletTransactionSubmission) {
        return reply.status(503).send({
          error: {
            code: "TRANSACTION_SUBMISSION_UNAVAILABLE",
            message: "Wallet transaction submission is not configured",
            requestId: request.id,
          },
        });
      }
      try {
        const result = await dependencies.walletTransactionSubmission.status(
          parsed.data.transactionHash,
        );
        operationalMonitor.recordTransactionState(result.confirmationState);
        return result;
      } catch (error) {
        if (error instanceof WalletTransactionSubmissionError) {
          return reply.status(error.statusCode).send({
            error: {
              code: error.code,
              message: error.message,
              requestId: request.id,
            },
          });
        }
        throw error;
      }
    },
  );

  app.post("/v1/audit/index", async (request, reply) => {
    if (!dependencies.vaultAuditIndexer) {
      return reply.status(503).send({
        error: {
          code: "AUDIT_INDEXER_UNAVAILABLE",
          message: "Audit event indexing is not configured",
          requestId: request.id,
        },
      });
    }
    try {
      const result = await dependencies.vaultAuditIndexer.sync();
      const lag = dependencies.vaultAuditIndexer.getLatestEventLagSeconds();
      if (lag !== undefined) operationalMonitor.recordIndexerLagSeconds(lag);
      return result;
    } catch (error) {
      await operationalMonitor.recordDependencyFailure(
        "stellar_rpc",
        "event_index",
        error,
      );
      return reply.status(502).send({
        error: {
          code: "STELLAR_RPC_UNAVAILABLE",
          message: "Stellar RPC could not provide vault events",
          requestId: request.id,
        },
      });
    }
  });

  app.get("/v1/audit/allocations/:allocationId", async (request, reply) => {
    const allocationId = z
      .object({ allocationId: z.string().regex(/^\d+$/) })
      .safeParse(request.params);
    if (!allocationId.success) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "allocationId must be an integer",
          requestId: request.id,
        },
      });
    }
    if (!dependencies.vaultAuditStore) {
      return reply.status(503).send({
        error: {
          code: "AUDIT_STORE_UNAVAILABLE",
          message: "Audit storage is not configured",
          requestId: request.id,
        },
      });
    }
    return {
      events: await dependencies.vaultAuditStore.listAllocation(
        config.STELLOC_VAULT_CONTRACT_ID,
        allocationId.data.allocationId,
      ),
    };
  });

  app.get("/v1/audit/payments/:paymentId", async (request, reply) => {
    const paymentId = z
      .object({ paymentId: z.string().regex(/^\d+$/) })
      .safeParse(request.params);
    if (!paymentId.success) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "paymentId must be an integer",
          requestId: request.id,
        },
      });
    }
    if (!dependencies.vaultAuditStore) {
      return reply.status(503).send({
        error: {
          code: "AUDIT_STORE_UNAVAILABLE",
          message: "Audit storage is not configured",
          requestId: request.id,
        },
      });
    }
    return {
      events: await dependencies.vaultAuditStore.listPayment(
        config.STELLOC_VAULT_CONTRACT_ID,
        paymentId.data.paymentId,
      ),
    };
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: {
        code: "NOT_FOUND",
        message: "This API route does not exist",
        requestId: request.id,
      },
    }),
  );

  app.setErrorHandler((error, request, reply) => {
    request.log.error(error, "Unhandled API error");
    const fastifyError = error as FastifyError;
    const statusCode =
      fastifyError.statusCode && fastifyError.statusCode >= 400
        ? fastifyError.statusCode
        : 500;

    return reply.status(statusCode).send({
      error: {
        code: statusCode === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
        message:
          statusCode === 500
            ? "An unexpected error occurred"
            : fastifyError.message,
        requestId: request.id,
      },
    });
  });

  return app;
}

function organizationError(
  error: unknown,
  requestId: string,
  reply: FastifyReply,
) {
  if (error instanceof OrganizationError)
    return reply
      .status(403)
      .send({ error: { code: error.code, message: error.message, requestId } });
  throw error;
}
