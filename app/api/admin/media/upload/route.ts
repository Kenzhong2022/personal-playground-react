import { NextResponse } from "next/server";
import { callPython, errorResponse } from "@/lib/pythonApi";

/**
 * @description 后台媒体上传转发层：multipart 原样透传给 Python 服务端
 *   （保留 Content-Type 边界，服务端校验媒体类型与大小），
 *   登录鉴权统一由 Python 端 router 级切面（Depends）完成，本路由纯透明转发
 */

/** @description Python 端按会话 Cookie 鉴权，转发请求必须带上浏览器的 Cookie */
function forwardHeaders(request: Request): Record<string, string> {
  const cookie = request.headers.get("cookie");
  return cookie ? { cookie } : {};
}

export async function POST(request: Request): Promise<NextResponse> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data")) {
    return NextResponse.json({ error: "请使用 multipart 上传" }, { status: 400 });
  }
  // 原样透传 multipart 请求体（含边界），由 Python 端解析文件与 prefix
  const body = await request.arrayBuffer();
  const { ok, status, body: resBody } = await callPython(
    "/api/admin/media/upload-file",
    {
      method: "POST",
      headers: { "Content-Type": contentType, ...forwardHeaders(request) },
      body,
    },
  );
  return ok ? NextResponse.json(resBody) : errorResponse(status, resBody);
}
