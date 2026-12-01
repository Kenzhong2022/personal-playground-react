import { NextResponse } from "next/server";
import { callPython } from "@/lib/pythonApi";

/**
 * @description 飞书 OAuth 回调路由（redirect_uri 指向本路由，需在飞书后台
 *   「重定向 URL」白名单登记，如 http://localhost:3000/api/admin/feishu-manager/oauth/callback）：
 *   收到 ?code=&state= 后带 Cookie 转发 Python 换 token 落库（state 绑定登录用户），
 *   最后把浏览器 302 回文档管理子页并通过 ?feishu_auth=ok|fail 通知结果
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const backUrl = new URL("/admin/feishu-manager/docs", url.origin);

  if (!code || !state) {
    backUrl.searchParams.set("feishu_auth", "fail");
    return NextResponse.redirect(backUrl);
  }

  const cookie = request.headers.get("cookie");
  const { ok } = await callPython("/api/feishu-manager/oauth/exchange", {
    method: "POST",
    headers: cookie
      ? { cookie, "Content-Type": "application/json" }
      : { "Content-Type": "application/json" },
    body: JSON.stringify({ code, state }),
  });

  backUrl.searchParams.set("feishu_auth", ok ? "ok" : "fail");
  return NextResponse.redirect(backUrl);
}
