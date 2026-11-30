import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { z } from "zod";

import {
  ApprovalAuthorizationService,
  isApprovalAuthorizationError,
} from "./approval-authorization.js";
import type { AppConfig } from "./config.js";

const paymentApprovalAuthorizationSchema = z.object({
  organizationId: z.string().uuid(),
  vaultContractId: z.string().min(1),
  allocationId: z.string().regex(/^\d+$/),
  requesterMemberId: z.string().uuid(),
  approverMemberId: z.string().uuid(),
});

export interface AppDependencies {
  approvalAuthorization?: ApprovalAuthorizationService;
}

export function buildApp(
  config: AppConfig,
  dependencies: AppDependencies = {},
): FastifyInstance {
  const app = Fastify({ logger: { level: config.LOG_LEVEL } });

  app.get("/health", async () => ({
    status: "ok",
    service: "stelloc-backend",
    environment: config.NODE_ENV,
  }));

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
      dependencies.approvalAuthorization.authorizePaymentApproval(parsed.data);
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

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: {
        code: "NOT_FOUND",
        message: `Route ${request.method} ${request.url} does not exist`,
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
