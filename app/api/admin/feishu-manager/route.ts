﻿import { NextResponse } from "next/server";
import { callPython, errorResponse } from "@/lib/pythonApi";
import { getFeishuAuthState, getFeishuAuthorizeUrl } from "@/lib/feishuAuth";

/**
 * @description 飞书用户身份接口转发层（user_access_token 按登录用户落库隔离，
 *   Python 端负责缓存与自动续期）：
 *   GET ?type=drive        —— 转发 /api/feishu-manager/drive/list，云盘根目录下本人文档列表
 *   GET ?type=drive-children&folderToken=
 *                          —— 转发 /api/feishu-manager/drive/children，
 *                             懒加载云盘文件夹下的本人文件（展开文件夹行时调用）
 *   GET ?type=wiki         —— 转发 /api/feishu-manager/wiki/list，「我的文档库」顶层节点
 *                             （Python 端只使用节点接口，不调 /wiki/v2/spaces 空间列表）
 *   GET ?type=wiki-nodes&spaceId=&parentNodeToken=
 *                          —— 转发 /api/feishu-manager/wiki/nodes，
 *                             懒加载某节点直属一级子节点（展开 has_child 行时调用）
 *   GET ?type=file-statistics&fileToken=&fileType=&refresh=
 *                          —— 转发 /api/feishu-manager/file-statistics，
 *                             单文件流量统计（uv/pv/点赞），落库 5 分钟内复用
 *   GET ?type=auth-status  —— 当前用户是否已授权（核心查询在 lib/feishuAuth，与
 *                             服务端组件共用）
 *   GET ?type=oauth-start  —— 生成 OAuth 授权链接（透传 origin 拼回调地址，核心
 *                             查询在 lib/feishuAuth）：默认返回 authorize_url JSON
 *                             供前端钩子跳转；redirect=1 时 302 直接跳飞书
 *                             （服务端组件的纯链接按钮使用，保证 state 时效）
 *   POST action=oauth-exchange —— 传 code + state，转发 /api/feishu-manager/oauth/exchange
 *   Python 端未授权时返回 401，原样透传给前端引导重新授权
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

/** @description 带 Cookie 转发请求到 Python 端 */
async function forwardWithCookie(
  request: Request,
  method: "GET" | "POST",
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

/** @description 前端站点 origin（生成飞书回调 redirect_uri 用） */
function originOf(request: Request): string {
  const url = new URL(request.url);
  const proto = url.searchParams.get("proto") ?? url.protocol.replace(":", "");
  const host = url.searchParams.get("host") ?? request.headers.get("host");
  return host ? `${proto}://${host}` : "";
}

export async function GET(request: Request): Promise<NextResponse> {
  const user = await currentUser(request);
  if (!user?.id) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  const refreshSuffix = params.get("refresh") === "true" ? "?refresh=true" : "";

  if (type === "drive-children") {
    const folderToken = params.get("folderToken") ?? "";
    if (!folderToken) {
      return NextResponse.json({ error: "缺少 folderToken" }, { status: 400 });
    }
    const query = new URLSearchParams({ folder_token: folderToken });
    if (params.get("refresh") === "true") query.set("refresh", "true");
    const { ok, status, body } = await callPython(
      `/api/feishu-manager/drive/children?${query.toString()}`,
      {
        headers: request.headers.get("cookie")
          ? { cookie: request.headers.get("cookie") as string }
          : {},
      },
    );
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (type === "wiki-nodes") {
    const spaceId = params.get("spaceId") ?? "";
    const parentNodeToken = params.get("parentNodeToken") ?? "";
    if (!spaceId) {
      return NextResponse.json({ error: "缺少 spaceId" }, { status: 400 });
    }
    const query = new URLSearchParams({ space_id: spaceId });
    if (parentNodeToken) query.set("parent_node_token", parentNodeToken);
    if (params.get("refresh") === "true") query.set("refresh", "true");
    const { ok, status, body } = await callPython(
      `/api/feishu-manager/wiki/nodes?${query.toString()}`,
      {
        headers: request.headers.get("cookie")
          ? { cookie: request.headers.get("cookie") as string }
          : {},
      },
    );
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (type === "file-statistics") {
    const fileToken = params.get("fileToken") ?? "";
    const fileType = params.get("fileType") ?? "docx";
    if (!fileToken) {
      return NextResponse.json({ error: "缺少 fileToken" }, { status: 400 });
    }
    const query = new URLSearchParams({
      file_token: fileToken,
      file_type: fileType,
    });
    if (params.get("refresh") === "true") query.set("refresh", "true");
    const { ok, status, body } = await callPython(
      `/api/feishu-manager/file-statistics?${query.toString()}`,
      {
        headers: request.headers.get("cookie")
          ? { cookie: request.headers.get("cookie") as string }
          : {},
      },
    );
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  // 授权门查询：核心逻辑在 lib（route / 服务端组件共用），此处只做 HTTP 映射
  if (type === "auth-status") {
    const res = await getFeishuAuthState(request.headers.get("cookie"));
    return res.ok
      ? NextResponse.json({ authorized: res.data })
      : errorResponse(res.status, { error: res.error });
  }

  if (type === "drive" || type === "wiki") {
    const path =
      type === "drive"
        ? `/api/feishu-manager/drive/list${refreshSuffix}`
        : `/api/feishu-manager/wiki/list${refreshSuffix}`;
    const { ok, status, body } = await callPython(path, {
      headers: request.headers.get("cookie")
        ? { cookie: request.headers.get("cookie") as string }
        : {},
    });
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (type === "oauth-start") {
    const origin = originOf(request);
    if (!origin) {
      return NextResponse.json({ error: "无法推导前端 origin" }, { status: 400 });
    }
    const res = await getFeishuAuthorizeUrl(request.headers.get("cookie"), origin);
    if (!res.ok) {
      return errorResponse(res.status, { error: res.error });
    }
    // redirect=1：服务端组件的「去授权」按钮是纯 <a> 链接（无 onClick），
    // 点击时现场生成授权链接并 302 跳飞书——state 时效不因页面停留而过期；
    // 不带 redirect 参数时保持原 JSON 返回（前端钩子仍在使用）
    if (new URL(request.url).searchParams.get("redirect") === "1") {
      return NextResponse.redirect(res.data, 302);
    }
    return NextResponse.json({ authorize_url: res.data });
  }

  return NextResponse.json(
    {
      error:
        "type 必须为 drive | drive-children | wiki | wiki-nodes | file-statistics | auth-status | oauth-start",
    },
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
    code?: unknown;
    state?: unknown;
  } | null;
  const action = typeof payload?.action === "string" ? payload.action : "";

  if (action === "oauth-exchange") {
    if (typeof payload?.code !== "string" || typeof payload?.state !== "string") {
      return NextResponse.json({ error: "请提供 code 和 state" }, { status: 400 });
    }
    return forwardWithCookie(request, "POST", "/api/feishu-manager/oauth/exchange", {
      code: payload.code,
      state: payload.state,
    });
  }

  return NextResponse.json({ error: "未知的操作类型" }, { status: 400 });
}
