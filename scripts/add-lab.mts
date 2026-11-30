import { readFile, writeFile } from "node:fs/promises";
import { labCatalogSchema } from "../services/api/src/services/lab-catalog.ts";

const [id, title, tool, ...extra] = process.argv.slice(2);
if (!id || !title || !tool || extra.length > 0) {
  throw new Error('Usage: node scripts/add-lab.mts <id> "<title>" <registered-tool>');
}

const path = new URL("../services/api/src/services/lab-catalog.json", import.meta.url);
const catalog = labCatalogSchema.parse(JSON.parse(await readFile(path, "utf8")));
const updated = labCatalogSchema.parse([
  ...catalog,
  {
    id,
    title,
    description: `Actions et résultats de ${title}.`,
    fields: [],
    action: { label: "Lancer", tool },
    results: [{ key: "status", label: "Statut" }],
  },
]);
await writeFile(path, JSON.stringify(updated, null, 2) + "\n");
console.log(`Lab ${id} ajouté. Le connecteur doit enregistrer l’outil ${tool}.`);
