import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";

const PORT = 4317;
const pagesDir = path.join(process.cwd(), "e2e", "pages");
const axiosBundle = path.join(
  process.cwd(),
  "node_modules",
  "axios",
  "dist",
  "axios.min.js",
);

export const STREAM_LINES = [
  '{"type":"source","source":"live"}',
  '{"type":"result","id":"github"}',
  '{"type":"done"}',
];

export function startServer(port = PORT): Promise<Server> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://localhost:${port}`);

    if (url.pathname === "/vendor/axios.js") {
      try {
        const body = await readFile(axiosBundle);
        response.writeHead(200, {
          "content-type": "text/javascript; charset=utf-8",
        });
        response.end(body);
      } catch {
        response.writeHead(500, { "content-type": "text/plain" });
        response.end("axios not installed");
      }
      return;
    }

    // A real NDJSON API: one line every `gap` ms.
    if (url.pathname === "/api/stream") {
      const gap = Number(url.searchParams.get("gap") ?? "0");
      response.writeHead(200, { "content-type": "application/x-ndjson" });
      response.flushHeaders();
      for (const line of STREAM_LINES) {
        await new Promise((resolve) => setTimeout(resolve, gap));
        response.write(`${line}\n`);
      }
      response.end();
      return;
    }

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          real: true,
          method: request.method ?? "GET",
          path: url.pathname,
        }),
      );
      return;
    }

    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (!/^[a-z0-9-]+\.html$/i.test(file)) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("Not found");
      return;
    }

    try {
      const body = await readFile(path.join(pagesDir, file));
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(body);
    } catch {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("Not found");
    }
  });

  const { promise, resolve, reject } = Promise.withResolvers<Server>();
  server.once("error", reject);
  server.listen(port, () => resolve(server));
  return promise;
}

if (process.argv[1]?.endsWith("server.ts")) {
  startServer().then(() => {
    console.log(`Hammock fixture server on http://localhost:${PORT}`);
  });
}
