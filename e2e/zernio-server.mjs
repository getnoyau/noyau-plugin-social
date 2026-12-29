// The fake Zernio and Buffer APIs and the fake read-only services over HTTPS on this machine, and a copy of the plugin that talks to it instead of the real one.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ACCOUNTS, answer, store } from "../test/fake-zernio.js";
import { answerBuffer, bufferState } from "../test/fake-buffer.js";
import { answerService, HOSTS } from "../test/fake-services.js";
import { png } from "../test/png.js";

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
  const origin = `https://127.0.0.1:${port}`;
  // Pictures of the accounts and their posts, and the place where picked files go: all on this machine.
  const state = { requests: [], media: `${origin}/temp`, storage: `${origin}/store`, linkedinHost: `${origin}/services/api.linkedin.com`, picture: (seed) => `${origin}/pictures/${seed}.png` };
  state.buffer = bufferState({ media: `${origin}/temp` });
  state.accounts = ACCOUNTS.map((account, index) => ({ ...account, profilePicture: state.picture(40 + index) }));
  const server = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const sent = Buffer.concat(chunks);
    const url = new URL(request.url, origin);
    if (/^\/(?:pictures|temp)\//.test(url.pathname)) { response.writeHead(200, { "content-type": "image/png" }).end(png(Number.parseInt(url.pathname.split("/").at(-1), 10) || 1)); return; }
    const [, host, rest] = /^\/services\/([\w.]+)(\/.*)$/.exec(url.pathname) || [];
    if (host) { const { status, body } = answerService(new URL(`https://${host}${rest}${url.search}`), request.headers, state, { method: request.method, body: sent }); response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); return; }
    const [, part, place] = /^\/buffer\/(api|uploads)(\/.*)$/.exec(url.pathname) || [];
    if (part) { const { status, body } = answerBuffer(new URL(`https://${part}.buffer.com${place}`), request.headers, state.buffer, place === "/uploads" ? sent : sent.toString("utf8")); response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); return; }
    const json = !url.pathname.startsWith("/store") && (request.headers["content-type"] || "application/json").startsWith("application/json");
    const { status, body } = url.pathname.startsWith("/store") ? store(url, request.headers, state, sent) : answer(request.method, url, request.headers, state, json ? sent.toString("utf8") : sent);
    setTimeout(() => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)), state.delay || 0);
  });
  await new Promise((resolve, reject) => { server.once("error", reject).listen(port, "127.0.0.1", resolve); });

  const plugin = path.join(dir, "plugin");
  for (const name of ["noyau-plugin.json", "package.json", "icon.svg", "LICENSE", "README.md", "server.js", "lib", "ui"]) await fs.cp(path.join(root, name), path.join(plugin, name), { recursive: true });
  await replaceIn(path.join(plugin, "lib/providers/zernio/api.js"), "https://api.zernio.com/v2", `${origin}/v2`);
  for (const [host, id] of Object.entries(HOSTS)) await replaceIn(path.join(plugin, `lib/providers/${id}.js`), `https://${host}`, `${origin}/services/${host}`);
  // Instagram has two hosts: the one of Unified Login is the one of Facebook.
  await replaceIn(path.join(plugin, "lib/providers/instagram.js"), "https://graph.facebook.com", `${origin}/services/graph.facebook.com`);
  // A host left as it is would be called for real.
  for (const name of (await fs.readdir(path.join(plugin, "lib/providers"))).filter((file) => file.endsWith(".js"))) {
    const text = await fs.readFile(path.join(plugin, "lib/providers", name), "utf8");
    const left = Object.keys(HOSTS).find((host) => text.includes(`https://${host}`));
    if (left) throw new Error(`${name} would call ${left} for real`);
  }
  await replaceIn(path.join(plugin, "lib/providers/buffer/api.js"), "https://api.buffer.com", `${origin}/buffer/api/`);
  await replaceIn(path.join(plugin, "lib/providers/buffer/files.js"), "https://uploads.buffer.com", `${origin}/buffer/uploads`);
  await replaceIn(path.join(plugin, "noyau-plugin.json"), "network:api.zernio.com", "network:127.0.0.1");
  await replaceIn(path.join(plugin, "noyau-plugin.json"), '"id": "noyau-social"', '"id": "social-copy"');
  return { state, plugin, cert, async stop() { server.closeAllConnections(); await new Promise((resolve) => { server.close(resolve); }); await fs.rm(dir, { recursive: true, force: true }); } };
}
