import fs from "node:fs/promises";
import http, { type Server } from "node:http";
import path from "node:path";

export interface RunningTestServer {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

export async function startTestServer(): Promise<RunningTestServer> {
  const fixture = await fs.readFile(
    path.resolve("tests/fixtures/article.html"),
    "utf8"
  );
  const server = http.createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { location: "/article" });
      response.end();
      return;
    }
    if (request.url === "/large") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(`<p>${"x".repeat(10_000)}</p>`);
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(fixture);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Test server did not bind to a TCP port.");
  }

  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      })
  };
}
