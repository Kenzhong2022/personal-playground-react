import { callPython } from "@/lib/pythonApi";
import type { FeishuAuthQuery } from "@/lib/feishuAuth";

/**
 * @description 飞书私聊对话查询（与 HTTP 层解耦的单一事实源，模式同 feishuAuth）：
 *   API route 与服务端组件共用同一实现——route 传入 Request 的 cookie 头，
 *   服务端组件传入 next/headers 的 cookies().toString()；
 *   lib 自身不依赖 Request / next/headers，保持两端通用且可单测。
 *   「监控」是对话行级的后续功能（enable_monitor 字段已预留），与列表本身
 *   解耦；后端路径 /api/feishu-chat/monitors 与 feishu_chat_monitor 表沿用
 *   既有命名（后端契约未改），前端语义统一为「登记的对话」
 */

/** @description 已登记的对话行（Python 端 feishu_chat_monitor 表） */
export type RegisteredChat = {
  id: number;
  owner_open_id: string | null;
  target_open_id: string | null;
  chat_id: string;
  last_read_message_id: string | null;
  enable_monitor: boolean;
  created_at: string;
  updated_at: string;
};

/** @description 拉取已登记的私聊对话列表（cookie 转发 Python 端按登录用户返回） */
export async function getRegisteredChats(
  cookie: string | null,
): Promise<FeishuAuthQuery<RegisteredChat[]>> {
  const { ok, status, body } = await callPython("/api/feishu-chat/monitors", {
    headers: cookie ? { cookie } : {},
  });
  if (!ok) {
    return {
      ok: false,
      status,
      error:
        (body as { detail?: string })?.detail ??
        (body as { error?: string })?.error ??
        "拉取对话列表失败",
    };
  }
  const items = (body as { items?: RegisteredChat[] }).items;
  return { ok: true, data: Array.isArray(items) ? items : [] };
}
