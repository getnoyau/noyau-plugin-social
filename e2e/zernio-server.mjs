// The fake Zernio API over HTTPS on this machine, and a copy of the plugin that talks to it instead of the real one.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { answer } from "../test/fake-zernio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exec = promisify(execFile);

async function replaceIn(file, from, to) {
  const text = await fs.readFile(file, "utf8");
  if (!text.includes(from)) throw new Error(`${from} not found in ${file}`);
  await fs.writeFile(file, text.replace(from, to));
}

export async function startFakeZernio({ port = Number(process.env.SOCIAL_ZERNIO_PORT) || 4571 } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "noyau-social-"));
  const [key, cert] = ["key.pem", "cert.pem"].map((name) => path.join(dir, name));
  await exec("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert]);
  const state = { requests: [] };
  const server = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, async (request, response) => {
    let sent = "";
    for await (const chunk of request.setEncoding("utf8")) sent += chunk;
    const { status, body } = answer(request.method, new URL(request.url, `https://127.0.0.1:${port}`), request.headers, state, sent);
    setTimeout(() => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)), state.delay || 0);
  });
  await new Promise((resolve, reject) => { server.once("error", reject).listen(port, "127.0.0.1", resolve); });

  const plugin = path.join(dir, "plugin");
  for (const name of ["noyau-plugin.json", "package.json", "icon.svg", "LICENSE", "README.md", "server.js", "lib", "ui"]) await fs.cp(path.join(root, name), path.join(plugin, name), { recursive: true });
  await replaceIn(path.join(plugin, "lib/zernio.js"), "https://api.zernio.com/v2", `https://127.0.0.1:${port}/v2`);
  await replaceIn(path.join(plugin, "noyau-plugin.json"), "network:api.zernio.com", "network:127.0.0.1");
  await replaceIn(path.join(plugin, "noyau-plugin.json"), '"id": "noyau-social"', '"id": "social-copy"');
  return { state, plugin, cert, async stop() { server.closeAllConnections(); await new Promise((resolve) => { server.close(resolve); }); await fs.rm(dir, { recursive: true, force: true }); } };
}
