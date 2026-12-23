import { NextResponse } from "next/server";
import { callPython, errorResponse } from "@/lib/pythonApi";

/**
 * @description 后台小红书帖子转发层：列表（GET）与创建（POST）。
 *   登录鉴权统一由 Python 端 router 级切面（Depends）完成，本路由纯透明转发；
 *   数据读写（xhs_posts 表、service key）全部由 Python 服务端实现
 */

/** @description Python 端按会话 Cookie 鉴权，转发请求必须带上浏览器的 Cookie */
function forwardHeaders(request: Request): Record<string, string> {
  const cookie = request.headers.get("cookie");
  return cookie ? { cookie } : {};
}

/** @description 解析整数型 query 参数，非法值回退默认（避免透传触发英文 422） */
function toIntParam(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export async function GET(request: Request): Promise<NextResponse> {
  const params = new URL(request.url).searchParams;
  const offset = toIntParam(params.get("offset"), 0);
  const limit = toIntParam(params.get("limit"), 20);
  const { ok, status, body } = await callPython(
    `/api/admin/xhs-posts?offset=${offset}&limit=${limit}`,
    { headers: forwardHeaders(request) },
  );
  return ok ? NextResponse.json(body) : errorResponse(status, body);
}

export async function POST(request: Request): Promise<NextResponse> {
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return NextResponse.json({ error: "请求体必须为 JSON" }, { status: 400 });
  }
  const { ok, status, body } = await callPython("/api/admin/xhs-posts", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...forwardHeaders(request) },
    body: JSON.stringify(payload),
  });
  return ok ? NextResponse.json(body) : errorResponse(status, body);
}
