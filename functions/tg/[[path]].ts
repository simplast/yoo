// Cloudflare Pages Function: Telegram Bot API 反代
//
// 作用：把 https://doer-303.pages.dev/tg/bot<token>/<method> 原样转发到
// https://api.telegram.org/bot<token>/<method>。境内的 Hermes 主机直连
// api.telegram.org 会被墙（DNS 投毒 + IP 不可达），而 Pages 在境外，可作为透明中转。
//
// 访问控制：只放行 TG_BOT_ID（默认 9219409766）这一个 bot，其余返回 403。
// 想换 bot 时在 Pages 项目的环境变量里改 TG_BOT_ID，不用改代码。
// 支持 /tg/file/bot<token>/<file_path> 下载文件，也支持 POST multipart 上传。

interface Env {
  TG_BOT_ID?: string;
}

const UPSTREAM = "https://api.telegram.org";
const DEFAULT_BOT_ID = "9219409766";

export const onRequest = async (context: any): Promise<Response> => {
  const request = context.request as Request;
  const env = (context.env || {}) as Env;

  const url = new URL(request.url);
  // python-telegram-bot 下载文件时会对 token 里的 ":" 做 URL 编码（bot123%3A...），
  // Cloudflare 的 url.pathname 不会自动解码，直接匹配 bot(\d+): 会失败并落到 404。
  // 先还原 %3A，再交给下面的正则和上游。
  const rest = url.pathname.replace(/^\/tg\/?/, "").replace(/%3A/gi, ":");
  const allowedBotId = String(env.TG_BOT_ID || DEFAULT_BOT_ID).trim();

  const match = rest.match(/^(file\/)?bot(\d+):[A-Za-z0-9_-]+\/.+/);
  if (!match) {
    return new Response("not found", { status: 404 });
  }
  if (match[2] !== allowedBotId) {
    return new Response("forbidden", { status: 403 });
  }

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);

  const init: RequestInit & { duplex?: string } = {
    method: request.method,
    headers,
    redirect: "follow",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    init.duplex = "half";
  }

  const upstream = await fetch(`${UPSTREAM}/${rest}${url.search}`, init);

  const out = new Headers();
  const upstreamType = upstream.headers.get("content-type");
  if (upstreamType) out.set("content-type", upstreamType);
  out.set("cache-control", "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: out });
};
