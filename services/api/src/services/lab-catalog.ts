import { z } from "zod";
import catalog from "./lab-catalog.json" with { type: "json" };

const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/);
const tool = z.string().regex(/^[a-z][a-z0-9_.-]{1,127}$/);
const label = z.string().trim().min(1).max(200);
const definition = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,79}$/),
    title: label,
    description: label,
    fields: z
      .array(
        z
          .object({
            name: key,
            label,
            kind: z.enum(["text", "textarea"]),
            maxLength: z.number().int().min(1).max(8_000),
          })
          .strict(),
      )
      .max(20),
    action: z.object({ label, tool }).strict(),
    tracking: z
      .object({ tool, pending: z.array(key).min(1) })
      .strict()
      .optional(),
    results: z
      .array(
        z
          .object({
            key,
            label,
            kind: z.enum(["text", "details"]).optional(),
            source: z.literal("input").optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict()
  .superRefine((lab, context) => {
    const fields = new Set(lab.fields.map(({ name }) => name));
    if (fields.size !== lab.fields.length) {
      context.addIssue({ code: "custom", path: ["fields"], message: "Duplicate field." });
    }
    if (new Set(lab.results.map(({ key }) => key)).size !== lab.results.length) {
      context.addIssue({ code: "custom", path: ["results"], message: "Duplicate result." });
    }
    if (lab.results.some((result) => result.source === "input" && !fields.has(result.key))) {
      context.addIssue({
        code: "custom",
        path: ["results"],
        message: "Input result has no field.",
      });
    }
  });

export const labCatalogSchema = z
  .array(definition)
  .refine(
    (entries) => new Set(entries.map(({ id }) => id)).size === entries.length,
    "Duplicate Lab id.",
  );

export const labs = labCatalogSchema.parse(catalog);
