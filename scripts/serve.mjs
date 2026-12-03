import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {dirname, resolve, sep, extname} from "node:path";
import {fileURLToPath} from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../public");
const port = Number(process.env.PORT || 4173);
const types = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml",".json":"application/json"};
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(root + sep)) {res.writeHead(403).end();return;}
    if (req.method !== "GET" && req.method !== "HEAD") {res.writeHead(405,{Allow:"GET, HEAD"}).end();return;}
    const body = await readFile(file);
    res.writeHead(200,{"Content-Type":types[extname(file)] ?? "application/octet-stream","X-Content-Type-Options":"nosniff"});
    res.end(req.method === "HEAD" ? undefined : body);
  } catch (e) {
    res.writeHead(e instanceof URIError ? 400 : 404).end();
  }
});
server.listen(port, "127.0.0.1", () => console.log("Listening on http://127.0.0.1:" + server.address().port));
