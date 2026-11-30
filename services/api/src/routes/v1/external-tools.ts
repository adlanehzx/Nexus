import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { FastifyPluginCallback } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { AuthorizationError, DependencyError, NotFoundError, ValidationError } from "@nexus/shared";
import { ToolExecutor } from "@nexus/tools";
import { z } from "zod";
import { ok } from "../../lib/response.js";
import { currentUser } from "../../plugins/authentication.js";
import { LabHistory } from "../../services/lab-history.js";
import { labs } from "../../services/lab-catalog.js";

const params = z.object({ labId: z.string().max(80), action: z.enum(["run", "status"]) });
const body = z.object({
  input: z.record(z.string(), z.string()),
  confirmed: z.boolean().default(false),
});
const executor = new ToolExecutor({
  retry: { attempts: 1, initialDelayMs: 0, maxDelayMs: 0, factor: 1, jitter: false },
});

export const externalToolsRoutes: FastifyPluginCallback = (fastify, _options, done) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const directory = process.env.NEXUS_RUNTIME_CONFIG_DIR;
  const history = new LabHistory(directory ? join(directory, "lab-history") : undefined);
  const access = { preHandler: app.requireAdmin };
  app.get("/labs/external-tools", access, async (request) =>
    ok(
      labs.map(({ action, tracking, ...lab }) => ({
        ...lab,
        action: action.label,
        pending: tracking?.pending ?? [],
        confirmationRequired:
          app.services.toolRegistry.get(action.tool)?.riskLevel !== "LOW" ||
          app.services.toolRegistry.get(action.tool)?.requiresConfirmation !== false,
        available:
          app.services.toolRegistry.has(action.tool) &&
          (!tracking || app.services.toolRegistry.has(tracking.tool)),
      })),
      request.id,
    ),
  );

  app.get(
    "/labs/external-tools/:labId/history",
    {
      ...access,
      schema: { params: params.pick({ labId: true }) },
    },
    async (request) => {
      if (!labs.some(({ id }) => id === request.params.labId))
        throw new NotFoundError({ message: "Lab unavailable." });
      return ok(await history.list(currentUser(request).userId, request.params.labId), request.id);
    },
  );

  app.post(
    "/labs/external-tools/:labId/:action",
    { ...access, schema: { params, body } },
    async (request) => {
      const lab = labs.find((item) => item.id === request.params.labId);
      const name = request.params.action === "run" ? lab?.action.tool : lab?.tracking?.tool;
      const tool = name ? app.services.toolRegistry.get<unknown>(name) : undefined;
      if (!tool) throw new NotFoundError({ message: "Lab action is unavailable." });
      const parsed = tool.inputSchema.safeParse(request.body.input);
      if (!parsed.success)
        throw new ValidationError({
          message: "Invalid lab input.",
          userMessage: "Vérifie les champs du formulaire.",
        });
      const context = {
        userId: currentUser(request).userId,
        runId: request.id,
        correlationId: request.id,
        conversationId: request.id,
        idempotencyKey: request.id,
        signal: AbortSignal.timeout(tool.timeoutMs ?? 30_000),
        onProgress: () => undefined,
      };
      const decision = await app.services.permissions.check(tool, parsed.data, {
        ...context,
        attempt: 1,
      });
      if (
        decision.effect === "deny" ||
        (decision.effect === "confirm" && !request.body.confirmed)
      ) {
        throw new AuthorizationError({ message: decision.reason, userMessage: decision.reason });
      }
      const result = await executor.execute(tool, parsed.data, context);
      if (!result.ok)
        throw new DependencyError({
          message: result.error.message,
          userMessage: result.error.message,
        });
      const output = z.record(z.string(), z.unknown()).parse(result.output);
      const resolved = {
        ...output,
        id: typeof output.id === "string" ? output.id : randomUUID(),
        status: typeof output.status === "string" ? output.status : "done",
        ...Object.fromEntries(
          (lab?.results ?? [])
            .filter(({ source }) => source === "input")
            .map(({ key }) => [key, request.body.input[key]]),
        ),
      };
      await history.save(context.userId, request.params.labId, resolved);
      return ok(resolved, request.id);
    },
  );
  done();
};
