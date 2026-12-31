// Cloudflare serves the site's files by itself. Only Unity's compressed files come through here:
// served as plain files, they would be compressed a second time and the game couldn't start.

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const TYPES: Record<string, string> = {
  data: "application/octet-stream",
  js: "text/javascript",
  wasm: "application/wasm",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await env.ASSETS.fetch(request);
    const type = TYPES[/\.(\w+)\.br$/.exec(new URL(request.url).pathname)?.[1] ?? ""];
    if (!type || !response.ok) return response;

    const headers = new Headers(response.headers);
    headers.set("Content-Type", type);
    headers.set("Content-Encoding", "br");
    headers.set("Cache-Control", "public, max-age=0, must-revalidate, no-transform");
    return new Response(response.body, { status: response.status, headers, encodeBody: "manual" });
  },
};
