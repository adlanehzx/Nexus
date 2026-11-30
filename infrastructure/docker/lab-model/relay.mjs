import { createServer } from "node:http";
import { requestNexusModel } from "./socket-client.mjs";

createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
    response.writeHead(404).end();
    return;
  }
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 100_000) {
        response.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const result = await requestNexusModel(Buffer.concat(chunks));
    response.writeHead(result.status, { "content-type": "application/json" }).end(result.body);
  } catch {
    response
      .writeHead(502, { "content-type": "application/json" })
      .end(JSON.stringify({ error: { message: "Nexus model bridge is unavailable." } }));
  }
}).listen(3211, "0.0.0.0");
