import { Button, Result } from "antd";
import { cookies } from "next/headers";
import PageLayout from "@/components/PageLayout";
import ChatsPanel from "@/components/feishu/ChatsPanel";
import { getFeishuAuthState } from "@/lib/feishuAuth";

/**
 * @description 对话管理（飞书管理子页，路由 /admin/feishu-manager/chats，服务端组件）：
 *   SSR 直查授权状态并分流——已授权渲染对话面板（登记一对一私聊会话
 *   chat_id、按会话查看历史消息、以本人身份代发）；未授权展示「去授权」，
 *   按钮为纯 <a> 链接，指向 oauth-start 的 redirect 模式（点击时现场生成
 *   授权链接并 302 跳飞书，state 时效不因页面停留而过期）；
 *   授权状态查询失败按未授权兜底。与文档管理子页共用同一 OAuth 流程，
 *   授权回调固定跳回文档管理页，完成后切回本页即可
 */
export default async function FeishuChatsPage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string | string[] | undefined }>;
}) {
  // 当前查看的会话由 URL ?chat=<chat_id> 驱动（「查看对话」按钮 push）：
  // Next 16 的 searchParams 是 Promise，须 await；选中态落在 URL 上，
  // Server Action 的 refresh() 刷新列表时会保留当前 query
  const chat = (await searchParams).chat;
  const selectedChatId = typeof chat === "string" && chat ? chat : null;
  // next/headers 的 cookies 仅服务端可读；拼接成请求头等价的字符串传给 lib
  const cookie = (await cookies()).toString() || null;
  const state = await getFeishuAuthState(cookie);
  // 查询失败（ok=false）一律按未授权处理，与原客户端钩子的 catch 行为一致
  const authorized = state.ok && state.data;

  // 未授权门禁页：antd 内置 status 图标 + 纯 <a> 链接按钮（服务端组件不直接
  // import @ant-design/icons——其入口桶文件无 "use client"，会在服务端图
  // 求值而报 createContext 错误）
  const gate = (
    <Result
      status="warning"
      title="尚未授权飞书"
      subTitle="授权后可登记私聊会话并查看 / 发送消息（需要 IM 消息读取与代发权限）"
      extra={
        <Button
          type="primary"
          // 传 href 时 Button 渲染为 <a>：整页跳转，无需 onClick 与客户端组件
          href="/api/admin/feishu-manager?type=oauth-start&redirect=1"
        >
          去授权
        </Button>
      }
    />
  );

  // 唯一决策点：已授权渲染监控面板，未授权回落到门禁页
  return (
    <PageLayout
      content={{ wrapInCard: true, className: "h-full overflow-hidden" }}
    >
      {authorized ? (
        <ChatsPanel selectedChatId={selectedChatId} />
      ) : (
        gate
      )}
    </PageLayout>
  );
}
