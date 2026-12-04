"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { callPython } from "@/lib/pythonApi";

/**
 * @description 对话列表的 Server Actions（面板服务端化后，登记 / 移除登记 /
 *   刷新不再走 /api/admin/feishu-chat 浏览器转发，直接由客户端交互岛调用，
 *   Cookie 经 next/headers 读取后转发 Python 端；后端路径沿用既有命名，
 *   「监控」是对话行级的后续功能，与列表动作解耦）：
 *     registerChat   —— POST /api/feishu-chat/monitors 登记对话（open_id 模式
 *                       会以本人身份真实发出初始化消息换取 chat_id）
 *     unregisterChat —— DELETE /api/feishu-chat/monitors/{chatId} 移除登记
 *     refreshChats   —— 仅触发路由刷新（供 useActionState 展示 pending 转圈）
 *   成功路径统一调用 refresh()：客户端路由刷新使服务端组件重跑取数，表格
 *   自动更新，交互岛无需再手动拉取列表；所有写动作都先校验登录态——Server
 *   Function 可被直接 POST 触达，不能只依赖 UI 门槛（见原 route.ts 转发层）
 */

/** @description Action 统一返回结构：失败带用户可读文案，客户端据此 toast */
export type ChatActionResult = { ok: true } | { ok: false; error: string };

/** @description 校验登录态并取转发 Cookie；未登录返回 null（写动作据此拒绝） */
async function requireLoginCookie(): Promise<string | null> {
  const cookie = (await cookies()).toString() || null;
  const me = await callPython("/api/auth/me", {
    headers: cookie ? { cookie } : {},
  });
  const user = me.ok ? (me.body as { user?: { id?: string } }).user : undefined;
  return user?.id ? cookie : null;
}

/** @description 把 Python 端 FastAPI 错误结构（{detail}）转成用户可读文案 */
function pythonError(body: unknown, fallback: string): string {
  return (
    (body as { detail?: string } | null)?.detail ??
    (body as { error?: string } | null)?.error ??
    fallback
  );
}

/** @description 触发一次服务端取数刷新（返回 null 以配平 useActionState 的状态类型） */
export async function refreshChats(): Promise<null> {
  refresh();
  return null;
}

/** @description 登记对话（登记 ≠ 创建：对话在飞书侧已存在，此处把它纳入管理。
 *  open_id 模式会以本人身份真实发出一条初始化消息换取 chat_id） */
export async function registerChat(input: {
  mode: "open_id" | "chat_id";
  value: string;
  initText?: string;
}): Promise<ChatActionResult> {
  const cookie = await requireLoginCookie();
  if (cookie === null) return { ok: false, error: "请先登录" };
  const value = typeof input?.value === "string" ? input.value.trim() : "";
  if (
    (input?.mode !== "open_id" && input?.mode !== "chat_id") ||
    !value
  ) {
    return {
      ok: false,
      error: "mode 必须为 open_id 或 chat_id，且 value 不能为空",
    };
  }
  const { ok, body } = await callPython("/api/feishu-chat/monitors", {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: input.mode,
      value,
      ...(input.mode === "open_id" && input.initText?.trim()
        ? { init_text: input.initText.trim() }
        : {}),
    }),
  });
  if (!ok) return { ok: false, error: pythonError(body, "登记失败") };
  refresh();
  return { ok: true };
}

/** @description 移除对话登记（不删除飞书侧聊天记录） */
export async function unregisterChat(
  chatId: string,
): Promise<ChatActionResult> {
  const cookie = await requireLoginCookie();
  if (cookie === null) return { ok: false, error: "请先登录" };
  if (typeof chatId !== "string" || !chatId.trim()) {
    return { ok: false, error: "缺少 chatId" };
  }
  const { ok, body } = await callPython(
    `/api/feishu-chat/monitors/${encodeURIComponent(chatId.trim())}`,
    { method: "DELETE", headers: { cookie } },
  );
  if (!ok) return { ok: false, error: pythonError(body, "移除登记失败") };
  refresh();
  return { ok: true };
}
