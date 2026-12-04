import { cookies } from "next/headers";
import { Alert, Card } from "antd";
import ChatMessagesPanel from "@/components/feishu/ChatMessagesPanel";
import ChatList from "@/components/feishu/ChatList";
import { getRegisteredChats } from "@/lib/feishuChat";

/**
 * @description 对话面板（飞书管理 · 对话管理页 /admin/feishu-manager/chats，
 *   服务端组件）：
 *   服务端直查 Python 端取已登记的对话列表（不再经浏览器 fetch 转发层），
 *   左侧渲染对话列表交互岛（ChatList：工具栏 / 表格 / 登记弹窗，登记与
 *   移除登记经 Server Actions 落库；登记 ≠ 创建——对话在飞书侧早已存在，
 *   登记是把已有对话纳入本页管理）；右侧常驻聊天面板（ChatMessagesPanel，
 *   仿飞书布局）——当前会话由 URL ?chat=<chat_id> 驱动（「查看对话」按钮
 *   push），服务端按该参数回查登记行后把 chat_id / owner / target open_id
 *   以可序列化 props 下发，未选择时面板展示 Result 占位提示
 *   行级「监控」开关、断点轮询、Agent 草稿、确认代发属于后续里程碑
 */
export default async function ChatsPanel({
  selectedChatId,
}: {
  selectedChatId: string | null;
}) {
  // next/headers 的 cookies 仅服务端可读；拼接成请求头等价的字符串传给 lib
  const cookie = (await cookies()).toString() || null;
  // 服务端直查已登记的对话列表；失败按空列表兜底并以 Alert 提示（服务端
  // 组件无法 toast），「刷新」经 Action 的 refresh() 重跑本组件后提示自动消失
  const chats = await getRegisteredChats(cookie);
  const items = chats.ok ? chats.data : [];
  // URL ?chat= 回查登记行，取得 owner / target open_id 供右侧面板判定
  // 「我」的气泡方向与顶栏展示；行已被移除时回退为未选择占位
  const selected = selectedChatId
    ? (items.find((item) => item.chat_id === selectedChatId) ?? null)
    : null;

  return (
    // 高度取确定值而非 h-full：PageLayout 的右侧 Layout 只有 maxHeight，
    // 百分比链在那里断裂（height:100% 解析为 auto，面板随内容无限生长，
    // 内部滚动永不触发）。100vh − 顶栏 64 − Content 上下 margin 48。
    // 根高确定后 flex stretch 让左右两列同时获得确定高度，消息流才能滚
    <div className="flex h-full overflow-hidden min-h-0 gap-3">
      {/* 左侧：对话列表交互岛（表格 render 函数列与弹窗交互不可跨 RSC
          边界序列化，留在客户端组件；数据由本组件取好后下发） */}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {!chats.ok && <Alert type="error" showIcon message={chats.error} />}
        <ChatList items={items} />
      </div>

      {/* 右侧：常驻聊天面板（仿飞书布局）；key 驱动重挂载，切换会话状态归零。
          本组件不 import @ant-design/icons——其入口桶文件无 "use client"，
          会在服务端求值而报 createContext 错误（图标均在客户端子组件内） */}
      <Card
        className="layout-fill-card w-[420px] shrink-0"
        styles={{ body: { padding: 12 } }}
      >
        <ChatMessagesPanel
          key={selected?.chat_id ?? "none"}
          chatId={selected?.chat_id ?? null}
          ownerOpenId={selected?.owner_open_id ?? null}
          targetOpenId={selected?.target_open_id ?? null}
        />
      </Card>
    </div>
  );
}
