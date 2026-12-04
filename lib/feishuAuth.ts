import { callPython } from "@/lib/pythonApi";

/**
 * @description 飞书授权核心查询（与 HTTP 层解耦的单一事实源）：
 *   API route 与服务端组件共用同一实现——route 传入 Request 的 cookie 头，
 *   服务端组件传入 next/headers 的 cookies().toString()；
 *   lib 自身不依赖 Request / next/headers，保持两端通用且可单测。
 *   返回可判别联合：route 用 status 还原 HTTP 错误码，页面用 ok 简化分流
 */

/** @description 飞书核心查询结果：成功带数据，失败带状态码与错误信息 */
export type FeishuAuthQuery<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

/** @description 查询当前登录用户是否已授权飞书（cookie 转发 Python 端按登录用户判定） */
export async function getFeishuAuthState(
  cookie: string | null,
): Promise<FeishuAuthQuery<boolean>> {
  const { ok, status, body } = await callPython(
    "/api/feishu-manager/auth/status",
    {
      headers: cookie ? { cookie } : {},
    },
  );
  if (!ok) {
    return {
      ok: false,
      status,
      error:
        (body as { error?: string })?.error ?? "查询授权状态失败",
    };
  }
  return {
    ok: true,
    data: (body as { authorized?: boolean }).authorized === true,
  };
}

/** @description 生成飞书 OAuth 授权链接（origin 用于 Python 端拼回调 redirect_uri） */
export async function getFeishuAuthorizeUrl(
  cookie: string | null,
  origin: string,
): Promise<FeishuAuthQuery<string>> {
  const { ok, status, body } = await callPython(
    `/api/feishu-manager/oauth/start?origin=${encodeURIComponent(origin)}`,
    { headers: cookie ? { cookie } : {} },
  );
  if (!ok) {
    return {
      ok: false,
      status,
      error:
        (body as { error?: string })?.error ?? "生成授权链接失败",
    };
  }
  const authorizeUrl = (body as { authorize_url?: string }).authorize_url;
  if (!authorizeUrl) {
    return { ok: false, status: 502, error: "生成授权链接失败" };
  }
  return { ok: true, data: authorizeUrl };
}
