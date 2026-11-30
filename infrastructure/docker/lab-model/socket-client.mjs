import { request } from "node:http";

export function requestNexusModel(body) {
  return new Promise((resolve, reject) => {
    const call = request(
      {
        socketPath: "/run/nexus-lab-model/model.sock",
        path: "/v1/chat/completions",
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(95_000),
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 502,
            body: Buffer.concat(chunks),
          }),
        );
        response.on("error", reject);
      },
    );
    call.on("error", reject);
    call.end(body);
  });
}
