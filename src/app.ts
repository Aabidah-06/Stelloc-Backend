import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { z } from "zod";
import { AccessControl, AccessControlError } from "./access-control.js";
import { OrganizationAdministrationService } from "./organization-administration.js";
import { OrganizationError, memberRoles } from "./organizations.js";
import {
  ConnectionCodeError,
  ConnectionCodeService,
} from "./connection-codes.js";
import {
  FinancialIdempotencyService,
  IdempotencyError,
  tenantSubmissionKey,
} from "./financial-idempotency.js";
import { JobQueue } from "./job-queue.js";
import {
  MemoryRateLimitStore,
  classifyRequest,
  rateBudget,
  type RateLimitStore,
} from "./rate-limit.js";
import { validateResponseForMethod } from "./response-contracts.js";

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

const paymentApprovalAuthorizationSchema = z
  .object({
    organizationId: z.string().uuid(),
    vaultContractId: z.string().min(1),
    allocationId: z.string().regex(/^\d+$/),
    requesterMemberId: z.string().uuid(),
    approverMemberId: z.string().uuid(),
  })
  .strict();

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
  connectionCodes?: ConnectionCodeService;
  financialIdempotency?: FinancialIdempotencyService;
  jobs?: JobQueue;
  rateLimitStore?: RateLimitStore;
  isOrganizationAdmin?: (
    organizationId: string,
    memberId: string,
  ) => Promise<boolean>;
}

export function buildApp(
  config: AppConfig,
  dependencies: AppDependencies = {},
): FastifyInstance {
  const app = Fastify({
    bodyLimit: 100_000,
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
          "req.body.code",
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
  const rateLimiter = dependencies.rateLimitStore ?? new MemoryRateLimitStore();
  const accessControl = dependencies.accessControl;
  const operationalMonitor =
    dependencies.operationalMonitor ?? new OperationalMonitor();
  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'",
    );
    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin))
      return reply.status(403).send({
        error: {
          code: "ORIGIN_FORBIDDEN",
          message: "Origin is not allowed",
          requestId: request.id,
        },
      });
    if (origin)
      reply
        .header("Access-Control-Allow-Origin", origin)
        .header("Vary", "Origin");
    if (request.method === "OPTIONS" && request.url.startsWith("/v1/"))
      return reply
        .status(204)
        .header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        .header(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, Idempotency-Key, X-Stelloc-Organization-Id",
        )
        .header("Access-Control-Max-Age", "600")
        .send();
    if (!request.url.startsWith("/v1/")) return;
    const category = classifyRequest(request.method, request.url);
    const contentLength = Number(request.headers["content-length"] ?? 0);
    const bodyCap =
      category === "connection-redeem" || category === "connection-admin"
        ? 2_048
        : category === "financial"
          ? 100_000
          : 16_384;
    if (request.method !== "GET" && contentLength > bodyCap)
      return reply.status(413).send({
        error: {
          code: "BODY_TOO_LARGE",
          message: "Request body exceeds this endpoint's size limit",
          requestId: request.id,
        },
      });
    const budget = rateBudget(category, config.STELLOC_RATE_LIMIT_MAX);
    // Do not trust arbitrary X-Forwarded-For values for actor identity.
    const principal = (() => {
      if (!accessControl || category === "connection-redeem") return undefined;
      try {
        return accessControl.authenticate(
          request.headers.authorization,
          request.headers["x-stelloc-organization-id"] as string | undefined,
        );
      } catch {
        return undefined;
      }
    })();
    const buckets = [
      {
        key: "ip|" + request.ip + "|" + category,
        maximum: budget,
      },
      ...(principal
        ? [
            {
              key:
                "actor|" +
                principal.organizationId +
                "|" +
                principal.memberId +
                "|" +
                category,
              maximum: budget,
            },
          ]
        : []),
    ];
    for (const bucket of buckets) {
      const result = await rateLimiter.consume(
        bucket.key,
        bucket.maximum,
        60_000,
      );
      if (!result.allowed) {
        operationalMonitor.recordAbuse(category, "rate_limited");
        return reply
          .status(429)
          .header("Retry-After", String(result.retryAfter))
          .send({
            error: {
              code: "RATE_LIMITED",
              message: "Too many requests; retry after the indicated delay",
              requestId: request.id,
            },
          });
      }
    }
  });
  app.addHook("onResponse", async (request, reply) => {
    operationalMonitor.recordHttpResponse(
      request.method,
      request.routeOptions.url ?? "unmatched",
      reply.statusCode,
    );
  });
  if (accessControl)
    app.addHook("onRequest", async (request, reply) => {
      if (
        !request.url.startsWith("/v1/") ||
        (request.method === "POST" &&
          request.url.split("?")[0] ===
            "/v1/organization/connection-codes/redeem")
      )
        return;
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

  app.addHook("preValidation", async (request, reply) => {
    if (
      request.url.startsWith("/v1/") &&
      typeof request.query === "object" &&
      request.query !== null &&
      Object.keys(request.query).length > 0
    )
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Unexpected query parameters",
          requestId: request.id,
        },
      });
  });
  app.addHook("preSerialization", async (request, reply, payload) => {
    if (
      !request.url.startsWith("/v1/") &&
      !["/health", "/ready", "/policy", "/release"].includes(request.url)
    )
      return payload;
    try {
      validateResponseForMethod(
        request.method,
        request.routeOptions.url ?? "",
        reply.statusCode,
        payload,
      );
    } catch {
      request.log.error("API response contract violation");
      reply.status(500);
      return {
        error: {
          code: "RESPONSE_CONTRACT_VIOLATION",
          message: "An unexpected error occurred",
          requestId: request.id,
        },
      };
    }
    return payload;
  });
  const requirePrincipal = (request: FastifyRequest) => {
    if (!accessControl)
      throw new ConnectionCodeError(
        "AUTHENTICATION_REQUIRED",
        "Authentication is unavailable",
        503,
      );
    return accessControl.authenticate(
      request.headers.authorization,
      request.headers["x-stelloc-organization-id"] as string | undefined,
    );
  };
  const withFinancialIdempotency = async <T>(
    request: FastifyRequest,
    action: string,
    payload: unknown,
    operation: (tenantKey: string) => Promise<T>,
  ): Promise<T> => {
    if (!dependencies.financialIdempotency || !accessControl)
      return operation(String(request.headers["idempotency-key"] ?? ""));
    const key = idempotencyKeySchema.safeParse(
      request.headers["idempotency-key"],
    );
    if (!key.success)
      throw new IdempotencyError(
        "IDEMPOTENCY_KEY_REQUIRED",
        "A valid UUID Idempotency-Key header is required",
        400,
      );
    const principal = requirePrincipal(request);
    return dependencies.financialIdempotency.run(
      principal.organizationId,
      action,
      key.data,
      payload,
      () => operation(tenantSubmissionKey(principal.organizationId, key.data)),
    );
  };
  app.get("/health", async () => ({
    status: "ok",
    service: "stelloc-backend",
    environment: config.NODE_ENV,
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
  const codeIssueSchema = z
    .object({
      targetMemberId: z.string().uuid(),
      ttlMinutes: z.number().int().min(5).max(60).default(15),
    })
    .strict();
  const codeRedeemSchema = z
    .object({
      code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      targetMemberId: z.string().uuid(),
    })
    .strict();
  app.post("/v1/organization/connection-codes", async (request, reply) => {
    const parsed = codeIssueSchema.safeParse(request.body);
    if (!parsed.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Invalid connection-code request",
          requestId: request.id,
        },
      });
    if (!dependencies.connectionCodes)
      return reply.status(503).send({
        error: {
          code: "CONNECTION_CODES_UNAVAILABLE",
          message: "Connection-code service unavailable",
          requestId: request.id,
        },
      });
    const result = await dependencies.connectionCodes.issue(
      requirePrincipal(request),
      parsed.data.targetMemberId,
      parsed.data.ttlMinutes,
    );
    reply.header("Cache-Control", "no-store");
    return reply.status(201).send(result);
  });
  app.post(
    "/v1/organization/connection-codes/redeem",
    async (request, reply) => {
      const parsed = codeRedeemSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.status(400).send({
          error: {
            code: "INVALID_REQUEST",
            message: "Invalid connection-code request",
            requestId: request.id,
          },
        });
      if (!dependencies.connectionCodes)
        return reply.status(503).send({
          error: {
            code: "CONNECTION_CODES_UNAVAILABLE",
            message: "Connection-code service unavailable",
            requestId: request.id,
          },
        });
      reply.header("Cache-Control", "no-store");
      return dependencies.connectionCodes.redeem(
        parsed.data.code,
        parsed.data.targetMemberId,
      );
    },
  );
  app.post(
    "/v1/organization/connection-codes/:id/revoke",
    async (request, reply) => {
      const parsed = z
        .object({ id: z.string().uuid() })
        .strict()
        .safeParse(request.params);
      if (!parsed.success)
        return reply.status(400).send({
          error: {
            code: "INVALID_REQUEST",
            message: "Invalid connection-code identifier",
            requestId: request.id,
          },
        });
      if (!dependencies.connectionCodes)
        return reply.status(503).send({
          error: {
            code: "CONNECTION_CODES_UNAVAILABLE",
            message: "Connection-code service unavailable",
            requestId: request.id,
          },
        });
      await dependencies.connectionCodes.revoke(
        requirePrincipal(request),
        parsed.data.id,
      );
      return { revoked: true };
    },
  );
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
      return await withFinancialIdempotency(
        request,
        "authorize-payment",
        parsed.data,
        async () => {
          await dependencies.approvalAuthorization!.authorizePaymentApproval(
            parsed.data,
          );
          return { authorized: true };
        },
      );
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
      return await withFinancialIdempotency(
        request,
        "prepare-" + parsed.data.action,
        parsed.data,
        async () =>
          dependencies.vaultTransactions!.prepare(
            parsed.data as VaultTransactionRequest,
          ),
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
      return await withFinancialIdempotency(
        request,
        "submit-signed-transaction",
        parsed.data,
        async (tenantKey) => {
          const submitted =
            await dependencies.walletTransactionSubmission!.submit(
              parsed.data.signedTransactionXdr,
              tenantKey || idempotencyKey.data,
            );
          return { ...submitted, idempotencyKey: idempotencyKey.data };
        },
      );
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
        return await dependencies.walletTransactionSubmission.status(
          parsed.data.transactionHash,
        );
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
    const parsed = z
      .object({})
      .strict()
      .safeParse(request.body ?? {});
    if (!parsed.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Indexing request must be empty",
          requestId: request.id,
        },
      });
    if (dependencies.jobs && dependencies.vaultAuditIndexer) {
      const principal = requirePrincipal(request);
      const queued = await dependencies.jobs.enqueue(principal.organizationId, {
        type: "audit-index",
        payload: {},
      });
      return reply.status(202).send(queued);
    }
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
      return await dependencies.vaultAuditIndexer.sync();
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

  app.post("/v1/jobs/reconcile", async (request, reply) => {
    const parsed = z
      .object({ transactionHash: transactionHashSchema })
      .strict()
      .safeParse(request.body);
    if (!parsed.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Invalid transaction hash",
          requestId: request.id,
        },
      });
    if (!dependencies.jobs)
      return reply.status(503).send({
        error: {
          code: "QUEUE_UNAVAILABLE",
          message: "Background jobs are unavailable",
          requestId: request.id,
        },
      });
    const principal = requirePrincipal(request);
    return reply.status(202).send(
      await dependencies.jobs.enqueue(principal.organizationId, {
        type: "transaction-reconcile",
        payload: parsed.data,
      }),
    );
  });
  app.get("/v1/jobs/:id", async (request, reply) => {
    const parsed = z
      .object({ id: z.string().uuid() })
      .strict()
      .safeParse(request.params);
    if (!parsed.success)
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Invalid job ID",
          requestId: request.id,
        },
      });
    if (!dependencies.jobs)
      return reply.status(503).send({
        error: {
          code: "QUEUE_UNAVAILABLE",
          message: "Background jobs are unavailable",
          requestId: request.id,
        },
      });
    const principal = requirePrincipal(request);
    const job = await dependencies.jobs.get(
      parsed.data.id,
      principal.organizationId,
    );
    if (!job)
      return reply.status(404).send({
        error: {
          code: "JOB_NOT_FOUND",
          message: "Job not found",
          requestId: request.id,
        },
      });
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      result: job.result ?? null,
      errorCode: job.errorCode ?? null,
    };
  });
  app.post("/v1/jobs/:id/retry", async (request, reply) => {
    const parsed = z
      .object({ id: z.string().uuid() })
      .strict()
      .safeParse(request.params);
    if (
      !parsed.success ||
      (request.body !== undefined &&
        !z.object({}).strict().safeParse(request.body).success)
    )
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "Invalid retry request",
          requestId: request.id,
        },
      });
    if (!dependencies.jobs || !dependencies.isOrganizationAdmin)
      return reply.status(503).send({
        error: {
          code: "QUEUE_UNAVAILABLE",
          message: "Background jobs are unavailable",
          requestId: request.id,
        },
      });
    const principal = requirePrincipal(request);
    if (
      !(await dependencies.isOrganizationAdmin(
        principal.organizationId,
        principal.memberId,
      ))
    )
      return reply.status(403).send({
        error: {
          code: "ORGANIZATION_ADMIN_REQUIRED",
          message: "Organization administrator required",
          requestId: request.id,
        },
      });
    if (
      !(await dependencies.jobs.retryDead(
        parsed.data.id,
        principal.organizationId,
      ))
    )
      return reply.status(404).send({
        error: {
          code: "DEAD_LETTER_NOT_FOUND",
          message: "Dead-letter job not found",
          requestId: request.id,
        },
      });
    return { retried: true };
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
        message: "Route not found",
        requestId: request.id,
      },
    }),
  );

  app.setErrorHandler((error, request, reply) => {
    if (
      error instanceof ConnectionCodeError ||
      error instanceof IdempotencyError ||
      error instanceof AccessControlError
    ) {
      const statusCode =
        error instanceof AccessControlError ? 401 : error.statusCode;
      return reply.status(statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          requestId: request.id,
        },
      });
    }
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
            : statusCode === 413
              ? "Request body is too large"
              : statusCode === 400
                ? "Malformed request"
                : "Request could not be processed",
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
