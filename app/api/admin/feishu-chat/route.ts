import { NextResponse } from "next/server";
import { callPython, errorResponse } from "@/lib/pythonApi";

/**
 * @description 飞书私聊监控接口转发层（会话鉴权沿用 feishu-manager 转发模式）：
 *   GET ?type=monitors      —— 转发 /api/feishu-chat/monitors，已登记的监控会话列表
 *   GET ?type=messages&chatId=oc_xxx&pageSize=&pageToken=
 *                           —— 转发 /api/feishu-chat/messages，会话历史消息（最新在前）
 *   POST action=add         —— {mode: "open_id"|"chat_id", value, initText?}
 *                              转发 /api/feishu-chat/monitors 新增监控会话
 *   POST action=remove      —— {chatId} 转发 DELETE /api/feishu-chat/monitors/{chatId}
 *   Python 端未授权返回 401，原样透传给前端引导重新授权
 */

/** @description Cookie 转发校验登录态 */
async function currentUser(request: Request) {
  const cookie = request.headers.get("cookie");
  const me = await callPython("/api/auth/me", {
    headers: cookie ? { cookie } : {},
  });
  return me.ok
    ? (me.body as { user?: { id?: string } }).user
    : undefined;
}

/** @description 带 Cookie 转发 GET/POST/DELETE 到 Python 端 */
async function forwardWithCookie(
  request: Request,
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: Record<string, unknown>,
): Promise<NextResponse> {
  const cookie = request.headers.get("cookie");
  const { ok, status, body: result } = await callPython(path, {
    method,
    headers: cookie
      ? { cookie, "Content-Type": "application/json" }
      : { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return ok ? NextResponse.json(result) : errorResponse(status, result);
}

export async function GET(request: Request): Promise<NextResponse> {
  const user = await currentUser(request);
  if (!user?.id) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const type = params.get("type");

  if (type === "monitors") {
    return forwardWithCookie(request, "GET", "/api/feishu-chat/monitors");
  }

  if (type === "messages") {
    const chatId = params.get("chatId") ?? "";
    if (!chatId) {
      return NextResponse.json({ error: "缺少 chatId" }, { status: 400 });
    }
    const query = new URLSearchParams({ chat_id: chatId });
    const pageSize = params.get("pageSize");
    if (pageSize) query.set("page_size", pageSize);
    const pageToken = params.get("pageToken");
    if (pageToken) query.set("page_token", pageToken);
    return forwardWithCookie(
      request,
      "GET",
      `/api/feishu-chat/messages?${query.toString()}`,
    );
  }

  return NextResponse.json(
    { error: "type 必须为 monitors | messages" },
    { status: 400 },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await currentUser(request);
  if (!user?.id) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  const payload = (await request.json().catch(() => null)) as {
    action?: unknown;
    mode?: unknown;
    value?: unknown;
    initText?: unknown;
    chatId?: unknown;
    text?: unknown;
  } | null;
  const action = typeof payload?.action === "string" ? payload.action : "";

  if (action === "add") {
    if (
      (payload?.mode !== "open_id" && payload?.mode !== "chat_id") ||
      typeof payload?.value !== "string" ||
      !payload.value.trim()
    ) {
      return NextResponse.json(
        { error: "mode 必须为 open_id 或 chat_id，且 value 不能为空" },
        { status: 400 },
      );
    }
    return forwardWithCookie(request, "POST", "/api/feishu-chat/monitors", {
      mode: payload.mode,
      value: payload.value.trim(),
      ...(typeof payload.initText === "string" && payload.initText
        ? { init_text: payload.initText }
        : {}),
    });
  }

  if (action === "send") {
    // 以本人身份向已登记会话发送文本消息（Python 端 POST /messages）
    if (typeof payload?.chatId !== "string" || !payload.chatId.trim()) {
      return NextResponse.json({ error: "缺少 chatId" }, { status: 400 });
    }
    if (typeof payload?.text !== "string" || !payload.text.trim()) {
      return NextResponse.json({ error: "消息内容不能为空" }, { status: 400 });
    }
    return forwardWithCookie(request, "POST", "/api/feishu-chat/messages", {
      chat_id: payload.chatId.trim(),
      text: payload.text.trim(),
    });
  }

  if (action === "remove") {
    if (typeof payload?.chatId !== "string" || !payload.chatId) {
      return NextResponse.json({ error: "缺少 chatId" }, { status: 400 });
    }
    return forwardWithCookie(
      request,
      "DELETE",
      `/api/feishu-chat/monitors/${encodeURIComponent(payload.chatId)}`,
    );
  }

  return NextResponse.json({ error: "未知的操作类型" }, { status: 400 });
}
