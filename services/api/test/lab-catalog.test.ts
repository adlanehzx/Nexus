import { expect, it, vi } from "vitest";
import { z } from "zod";
import { createAccount, makeApi } from "./harness.js";

it("lists Labs and runs only catalogued actions after confirmation", async () => {
  const harness = await makeApi();
  try {
    const admin = await createAccount(harness);
    const execute = vi.fn(async () => ({ id: "qa-run", status: "success" }));
    for (const name of ["specto.smoke.run", "specto.smoke.status", "other.run"]) {
      harness.services.toolRegistry.register(
        {
          name,
          description: name,
          inputSchema: z.object({}).strict(),
          outputSchema: z.object({ id: z.string(), status: z.string() }),
          riskLevel: "MEDIUM",
          requiredPermissions: [],
          requiresConfirmation: true,
          execute,
        },
        { replace: true },
      );
    }

    const catalog = await harness.app.inject({
      url: "/api/v1/labs/external-tools",
      headers: admin.authorization,
    });
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json().data).toContainEqual(
      expect.objectContaining({ id: "specto", available: true, fields: [] }),
    );

    async function run(path: string, confirmed: boolean, input: Record<string, string> = {}) {
      return harness.app.inject({
        method: "POST",
        url: `/api/v1/labs/external-tools/${path}/run`,
        headers: admin.authorization,
        payload: { input, confirmed },
      });
    }

    expect((await run("specto", false)).statusCode).toBe(403);
    expect((await run("specto", true, { target: "override" })).statusCode).toBe(400);
    expect((await run("other", true)).statusCode).toBe(404);
    expect(execute).not.toHaveBeenCalled();
    const reply = await run("specto", true);
    expect(reply.statusCode).toBe(200);
    expect(reply.json().data).toEqual({ id: "qa-run", status: "success" });
    expect(execute).toHaveBeenCalledTimes(1);
    const history = await harness.app.inject({
      url: "/api/v1/labs/external-tools/specto/history",
      headers: admin.authorization,
    });
    expect(history.statusCode).toBe(200);
    expect(history.json().data).toEqual([
      expect.objectContaining({ result: { id: "qa-run", status: "success" } }),
    ]);
    const other = await createAccount(harness, "another-admin@example.test");
    await harness.services.users.setRole(other.userId, "ADMIN");
    const isolated = await harness.app.inject({
      url: "/api/v1/labs/external-tools/specto/history",
      headers: other.authorization,
    });
    expect(isolated.statusCode).toBe(200);
    expect(isolated.json().data).toEqual([]);
  } finally {
    await harness.close();
  }
});

it("restores an updated result from disk and keeps account histories separate", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { LabHistory } = await import("../src/services/lab-history.js");
  const directory = await mkdtemp(join(tmpdir(), "nexus-lab-history-test-"));
  try {
    const history = new LabHistory(directory);
    await history.save("first", "soravyn", { id: "job", status: "todo" });
    await history.save("first", "soravyn", { id: "job", status: "in_review", draft: "Brouillon" });
    const reopened = new LabHistory(directory);
    expect(await reopened.list("first", "soravyn")).toEqual([
      expect.objectContaining({ result: { id: "job", status: "in_review", draft: "Brouillon" } }),
    ]);
    expect(await reopened.list("second", "soravyn")).toEqual([]);
    expect(await reopened.list("first", "specto")).toEqual([]);
  } finally {
    await rm(directory, { recursive: true });
  }
});
