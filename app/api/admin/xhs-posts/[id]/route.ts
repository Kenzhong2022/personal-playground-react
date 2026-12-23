import { NextResponse } from "next/server";
import { callPython, errorResponse } from "@/lib/pythonApi";

/**
 * @description 后台小红书帖子单条转发层：详情（GET）/ 更新（PUT）/ 删除（DELETE）。
 *   登录鉴权统一由 Python 端 router 级切面（Depends）完成，本路由纯透明转发；
 *   数据操作全部由 Python 服务端实现
 */

/** @description Python 端按会话 Cookie 鉴权，转发请求必须带上浏览器的 Cookie */
function forwardHeaders(request: Request): Record<string, string> {
  const cookie = request.headers.get("cookie");
  return cookie ? { cookie } : {};
}

/** @description 动态路由参数（本版本 Next 中 params 为 Promise） */
type RouteContext = { params: Promise<{ id: string }> };

/** @description 校验路径参数为正整数，不合法返回 null */
function parsePostId(raw: string): number | null {
  const id = Number.parseInt(raw, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { id } = await context.params;
  const postId = parsePostId(id);
  if (postId === null) {
    return NextResponse.json({ error: "帖子 ID 不合法" }, { status: 400 });
  }
  const { ok, status, body } = await callPython(
    `/api/admin/xhs-posts/${postId}`,
    { headers: forwardHeaders(request) },
  );
  return ok ? NextResponse.json(body) : errorResponse(status, body);
}

export async function PUT(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { id } = await context.params;
  const postId = parsePostId(id);
  if (postId === null) {
    return NextResponse.json({ error: "帖子 ID 不合法" }, { status: 400 });
  }
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return NextResponse.json({ error: "请求体必须为 JSON" }, { status: 400 });
  }
  const { ok, status, body } = await callPython(`/api/admin/xhs-posts/${postId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...forwardHeaders(request) },
    body: JSON.stringify(payload),
  });
  return ok ? NextResponse.json(body) : errorResponse(status, body);
}

export async function DELETE(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { id } = await context.params;
  const postId = parsePostId(id);
  if (postId === null) {
    return NextResponse.json({ error: "帖子 ID 不合法" }, { status: 400 });
  }
  const { ok, status, body } = await callPython(
    `/api/admin/xhs-posts/${postId}`,
    { method: "DELETE", headers: forwardHeaders(request) },
  );
  return ok ? NextResponse.json(body) : errorResponse(status, body);
}
