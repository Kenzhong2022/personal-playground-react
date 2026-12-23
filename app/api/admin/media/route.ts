import { NextResponse } from "next/server";
import { callPython, errorResponse } from "@/lib/pythonApi";

/**
 * @description 后台媒体管理转发层：列表（GET）与重命名 / 删除（POST 按 action 分发）。
 *   登录鉴权统一由 Python 端 router 级切面（Depends）完成，本路由纯透明转发；
 *   Storage 操作（media 桶、service key）全部由 Python 服务端实现
 */

/** @description Python 端按会话 Cookie 鉴权，转发请求必须带上浏览器的 Cookie */
function forwardHeaders(request: Request): Record<string, string> {
  const cookie = request.headers.get("cookie");
  return cookie ? { cookie } : {};
}

export async function GET(request: Request): Promise<NextResponse> {
  const prefix = new URL(request.url).searchParams.get("prefix") ?? "";
  const { ok, status, body } = await callPython(
    `/api/admin/media?prefix=${encodeURIComponent(prefix)}`,
    { headers: forwardHeaders(request) },
  );
  return ok ? NextResponse.json(body) : errorResponse(status, body);
}

export async function POST(request: Request): Promise<NextResponse> {
  const payload = (await request.json().catch(() => null)) as {
    action?: string;
    paths?: unknown;
    from?: unknown;
    to?: unknown;
    name?: unknown;
    path?: unknown;
  } | null;

  if (payload?.action === "rename-folder") {
    if (typeof payload.from !== "string" || typeof payload.to !== "string") {
      return NextResponse.json({ error: "请提供原路径与新名称" }, { status: 400 });
    }
    const { ok, status, body } = await callPython(
      "/api/admin/media/rename-folder",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...forwardHeaders(request),
        },
        body: JSON.stringify({ from: payload.from, to: payload.to }),
      },
    );
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (payload?.action === "delete-folder") {
    if (typeof payload.path !== "string") {
      return NextResponse.json(
        { error: "请提供要删除的文件夹路径" },
        { status: 400 },
      );
    }
    const { ok, status, body } = await callPython(
      "/api/admin/media/delete-folder",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...forwardHeaders(request),
        },
        body: JSON.stringify({ path: payload.path }),
      },
    );
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (payload?.action === "create-folder") {
    if (typeof payload.name !== "string" || !payload.name.trim()) {
      return NextResponse.json({ error: "请提供文件夹名称" }, { status: 400 });
    }
    const { ok, status, body } = await callPython(
      "/api/admin/media/create-folder",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...forwardHeaders(request),
        },
        body: JSON.stringify({ name: payload.name }),
      },
    );
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (payload?.action === "delete") {
    if (
      !Array.isArray(payload.paths) ||
      payload.paths.length === 0 ||
      payload.paths.some((p) => typeof p !== "string")
    ) {
      return NextResponse.json({ error: "请提供要删除的路径" }, { status: 400 });
    }
    const { ok, status, body } = await callPython("/api/admin/media/delete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...forwardHeaders(request),
      },
      body: JSON.stringify({ paths: payload.paths }),
    });
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  if (payload?.action === "rename") {
    if (typeof payload.from !== "string" || typeof payload.to !== "string") {
      return NextResponse.json(
        { error: "请提供原路径与新路径" },
        { status: 400 },
      );
    }
    const { ok, status, body } = await callPython("/api/admin/media/rename", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...forwardHeaders(request),
      },
      body: JSON.stringify({ from: payload.from, to: payload.to }),
    });
    return ok ? NextResponse.json(body) : errorResponse(status, body);
  }

  return NextResponse.json({ error: "未知的操作类型" }, { status: 400 });
}
