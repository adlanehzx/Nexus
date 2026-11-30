import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const resultSchema = z.object({ id: z.string(), status: z.string() }).passthrough();
const entrySchema = z.object({ updatedAt: z.string(), result: resultSchema });
type Entry = z.infer<typeof entrySchema>;
type Result = z.infer<typeof resultSchema>;
const limit = 30;

function fileKey(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export class LabHistory {
  readonly #directory: string | undefined;
  readonly #memory = new Map<string, Entry[]>();

  constructor(directory: string | undefined) {
    this.#directory = directory;
  }

  async list(userId: string, labId: string): Promise<Entry[]> {
    const scope = fileKey(JSON.stringify([userId, labId]));
    if (!this.#directory) return this.#memory.get(scope) ?? [];
    const directory = join(this.#directory, scope);
    const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const entries = await Promise.all(
      files
        .filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
        .map(async (name) => {
          try {
            return entrySchema.parse(JSON.parse(await readFile(join(directory, name), "utf8")));
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
          }
        }),
    );
    return entries
      .filter((entry): entry is Entry => entry !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  async save(userId: string, labId: string, result: Result) {
    const scope = fileKey(JSON.stringify([userId, labId]));
    const entry = { updatedAt: new Date().toISOString(), result };
    if (!this.#directory) {
      const previous = this.#memory.get(scope) ?? [];
      this.#memory.set(
        scope,
        [entry, ...previous.filter((item) => item.result.id !== result.id)].slice(0, limit),
      );
      return;
    }
    const directory = join(this.#directory, scope);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, fileKey(result.id) + ".json");
    const temporary = join(directory, randomUUID() + ".tmp");
    try {
      await writeFile(temporary, JSON.stringify(entry), { flag: "wx", mode: 0o600 });
      await rename(temporary, path);
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }
}
