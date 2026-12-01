"use client";

import { useCallback, useEffect, useState } from "react";
import {
  App as AntApp,
  Button,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "antd";
import {
  ArrowDownOutlined,
  DeleteOutlined,
  MessageOutlined,
  PlusOutlined,
  ReloadOutlined,
  SendOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

/**
 * @description 私聊监控面板（飞书管理 · 对话管理页 /admin/feishu-manager/chats）：
 *   - 会话登记列表：chat_id / 对方 open_id / 断点状态，支持删除登记
 *   - 新增会话：① 对方 open_id（以本人身份发初始化消息换取 chat_id）
 *               ② 直接登记已有 chat_id（登记前试拉 1 条验证可读）
 *   - 查看消息：按 chat_id 拉取历史消息（最新在前，page_token 向更早翻页）
 *   断点轮询、Agent 草稿、确认代发属于后续里程碑
 */

/** @description 监控会话登记行（Python 端 feishu_chat_monitor 表） */
type MonitorItem = {
  id: number;
  owner_open_id: string | null;
  target_open_id: string | null;
  chat_id: string;
  last_read_message_id: string | null;
  enable_monitor: boolean;
  created_at: string;
  updated_at: string;
};

/** @description 会话消息（Python 端已把 body.content 解析为 text，其余类型保留原文） */
type ChatMessage = {
  message_id: string;
  msg_type: string;
  create_time: string;
  sender_id: string | null;
  sender_id_type: string | null;
  sender_type: string | null;
  text: string;
  raw_content: string;
};

const MSG_TYPE_LABELS: Record<string, string> = {
  text: "文本",
  post: "富文本",
  image: "图片",
  file: "文件",
  audio: "语音",
  media: "视频",
  sticker: "表情包",
  interactive: "卡片",
  share_chat: "群名片",
  share_user: "个人名片",
  system: "系统消息",
};

export default function ChatMonitorPanel() {
  const { message } = AntApp.useApp();
  // 会话登记列表；null = 尚未加载（首次挂载自动拉取）
  const [monitors, setMonitors] = useState<MonitorItem[] | null>(null);
  const [listLoading, setListLoading] = useState(false);
  // 新增会话弹窗
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<"open_id" | "chat_id">("open_id");
  const [addValue, setAddValue] = useState(
    "oc_34739f5ffdf5c1d7e17c462274e78c6e",
  );
  const [addInitText, setAddInitText] = useState("");
  const [adding, setAdding] = useState(false);
  // 消息查看弹窗：null = 关闭；chatId 指当前查看的会话
  const [viewing, setViewing] = useState<MonitorItem | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [pageToken, setPageToken] = useState("");
  const [hasMore, setHasMore] = useState(false);
  // 发送消息弹窗：null = 关闭；sendTarget 指当前发送目标会话
  const [sendTarget, setSendTarget] = useState<MonitorItem | null>(null);
  const [sendText, setSendText] = useState("");
  const [sending, setSending] = useState(false);

  /** @description 拉取已登记的监控会话列表 */
  const loadMonitors = useCallback(async () => {
    setListLoading(true);
    try {
      const res = await fetch("/api/admin/feishu-chat?type=monitors");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "拉取会话列表失败");
      setMonitors(
        Array.isArray(data.items) ? (data.items as MonitorItem[]) : [],
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : "拉取会话列表失败");
      setMonitors([]);
    } finally {
      setListLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void loadMonitors();
  }, [loadMonitors]);

  /** @description 新增监控会话（open_id 模式会真实发出一条初始化消息） */
  const submitAdd = useCallback(async () => {
    setAdding(true);
    try {
      const res = await fetch("/api/admin/feishu-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add",
          mode: addMode,
          value: addValue.trim(),
          ...(addMode === "open_id" && addInitText.trim()
            ? { initText: addInitText.trim() }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "新增失败");
      message.success("监控会话已登记");
      setAddOpen(false);
      setAddValue("");
      setAddInitText("");
      await loadMonitors();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "新增失败");
    } finally {
      setAdding(false);
    }
  }, [addMode, addValue, addInitText, loadMonitors, message]);

  /** @description 删除会话登记（不删除飞书侧聊天记录） */
  const submitRemove = useCallback(
    async (chatId: string) => {
      try {
        const res = await fetch("/api/admin/feishu-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "remove", chatId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "删除失败");
        message.success("已删除登记");
        await loadMonitors();
      } catch (err) {
        message.error(err instanceof Error ? err.message : "删除失败");
      }
    },
    [loadMonitors, message],
  );

  /** @description 以本人身份向目标会话发送文本消息（发送人 = 你的飞书账号） */
  const submitSend = useCallback(async () => {
    if (!sendTarget) return;
    setSending(true);
    try {
      const res = await fetch("/api/admin/feishu-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          chatId: sendTarget.chat_id,
          text: sendText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "发送失败");
      message.success(
        `已以你的身份发送（message_id: ${(data.message_id as string) ?? "-"}）`,
      );
      setSendTarget(null);
      setSendText("");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "发送失败");
    } finally {
      setSending(false);
    }
  }, [sendTarget, sendText, message]);

  /** @description 拉取会话消息：首页传 pageToken=""，翻页带上次返回的 page_token */
  const loadMessages = useCallback(
    async (chatId: string, token: string, append: boolean) => {
      setMessagesLoading(true);
      try {
        const query = new URLSearchParams({ chatId });
        if (token) query.set("pageToken", token);
        const res = await fetch(
          `/api/admin/feishu-chat?type=messages&${query.toString()}`,
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "拉取消息失败");
        const items = Array.isArray(data.items)
          ? (data.items as ChatMessage[])
          : [];
        setMessages((prev) => (append && prev ? [...prev, ...items] : items));
        setPageToken(data.page_token ?? "");
        setHasMore(data.has_more === true);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "拉取消息失败");
        if (!append) setMessages([]);
      } finally {
        setMessagesLoading(false);
      }
    },
    [message],
  );

  /** @description 发送人显示：与登记 owner_open_id 相同 → 我；应用 → 应用；否则对方 */
  const senderLabel = useCallback(
    (msg: ChatMessage) => {
      if (msg.sender_type === "app") return "应用";
      if (
        msg.sender_id_type === "open_id" &&
        msg.sender_id &&
        msg.sender_id === viewing?.owner_open_id
      )
        return "我";
      return "对方";
    },
    [viewing],
  );

  const monitorColumns: TableColumnsType<MonitorItem> = [
    {
      title: "chat_id",
      dataIndex: "chat_id",
      ellipsis: true,
      render: (v: string) => (
        <Typography.Text code copyable={{ tooltips: ["复制", "已复制"] }}>
          {v}
        </Typography.Text>
      ),
    },
    {
      title: "对方 open_id",
      dataIndex: "target_open_id",
      width: 240,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <Typography.Text code ellipsis>
            {v}
          </Typography.Text>
        ) : (
          <Tag>未记录</Tag>
        ),
    },
    {
      title: "断点",
      dataIndex: "last_read_message_id",
      width: 100,
      render: (v: string | null) =>
        v ? <Tag color="blue">已初始化</Tag> : <Tag>待初始化</Tag>,
    },
    {
      title: "登记时间",
      dataIndex: "created_at",
      width: 160,
      render: (t: string) => (t ? dayjs(t).format("YYYY-MM-DD HH:mm") : "-"),
    },
    {
      title: "操作",
      key: "action",
      width: 250,
      render: (_, record) => (
        <Space size={4}>
          <Button
            size="small"
            icon={<SendOutlined />}
            onClick={() => {
              setSendTarget(record);
              setSendText("");
            }}
          >
            发消息
          </Button>
          <Button
            size="small"
            icon={<MessageOutlined />}
            onClick={() => {
              setViewing(record);
              setMessages(null);
              setPageToken("");
              setHasMore(false);
              void loadMessages(record.chat_id, "", false);
            }}
          >
            消息
          </Button>
          <Popconfirm
            title="删除该会话登记？"
            description="只移除监控登记，不影响飞书侧聊天记录"
            onConfirm={() => void submitRemove(record.chat_id)}
          >
            <Button size="small" danger icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Typography.Text type="secondary" className="text-xs">
          一行 = 一组一对一私聊会话（chat_id 与「你 ↔
          对方」窗口一一对应且稳定不变）；
          官方无接口可批量列出全部私聊，需逐个登记监控对象。
        </Typography.Text>
        <Space>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={listLoading}
            onClick={() => void loadMonitors()}
          >
            刷新
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setAddMode("open_id");
              setAddValue("");
              setAddInitText("");
              setAddOpen(true);
            }}
          >
            新增会话
          </Button>
        </Space>
      </div>
      <Table<MonitorItem>
        rowKey={(r) => r.chat_id}
        columns={monitorColumns}
        dataSource={monitors ?? []}
        loading={monitors === null || listLoading}
        pagination={{ hideOnSinglePage: true, showSizeChanger: false }}
        locale={{
          emptyText: (
            <Empty description="还没有登记监控会话，点右上角「新增会话」" />
          ),
        }}
      />

      {/* 新增会话弹窗 */}
      <Modal
        open={addOpen}
        title="新增监控会话"
        okText="登记"
        cancelText="取消"
        confirmLoading={adding}
        okButtonProps={{ disabled: !addValue.trim() }}
        onOk={() => void submitAdd()}
        onCancel={() => setAddOpen(false)}
      >
        <div className="flex flex-col gap-3">
          <Radio.Group
            value={addMode}
            onChange={(e) =>
              setAddMode(e.target.value as "open_id" | "chat_id")
            }
          >
            <Radio.Button value="open_id">对方 open_id</Radio.Button>
            <Radio.Button value="chat_id">已有 chat_id</Radio.Button>
          </Radio.Group>
          {addMode === "open_id" ? (
            <>
              <Input
                placeholder="ou_xxxx（对方 open_id，以 ou_ 开头）"
                value={addValue}
                onChange={(e) => setAddValue(e.target.value)}
              />
              <Input.TextArea
                placeholder="初始化消息内容（可选，默认发送固定接入提示；该消息会以你的身份真实发出）"
                autoSize={{ minRows: 2, maxRows: 4 }}
                value={addInitText}
                onChange={(e) => setAddInitText(e.target.value)}
              />
              <Typography.Text type="secondary" className="text-xs">
                登记时会以你的身份向对方发送一条初始化文本消息，从发送结果中提取
                私聊
                chat_id（oc_xxx）落库。若对方不在应用可用范围内会报错并给出提示。
              </Typography.Text>
            </>
          ) : (
            <>
              <Input
                placeholder="oc_xxxx（已知的私聊 chat_id，以 oc_ 开头）"
                value={addValue}
                onChange={(e) => setAddValue(e.target.value)}
              />
              <Typography.Text type="secondary" className="text-xs">
                登记前会先试拉 1
                条消息验证会话有效、当前授权可读；不发送任何消息。
              </Typography.Text>
            </>
          )}
        </div>
      </Modal>

      {/* 发送消息弹窗（以本人身份代发测试） */}
      <Modal
        open={sendTarget !== null}
        title={
          <span className="break-all">
            <SendOutlined /> 发送消息：{sendTarget?.chat_id}
          </span>
        }
        okText="发送"
        cancelText="取消"
        confirmLoading={sending}
        okButtonProps={{ disabled: !sendText.trim() }}
        onOk={() => void submitSend()}
        onCancel={() => setSendTarget(null)}
      >
        <div className="flex flex-col gap-3">
          <Input.TextArea
            placeholder="要以你的身份发送的文本内容"
            autoSize={{ minRows: 3, maxRows: 6 }}
            value={sendText}
            onChange={(e) => setSendText(e.target.value)}
          />
          <Typography.Text type="secondary" className="text-xs">
            消息会以你的飞书账号出现在原生私聊窗口，发送人与手打完全一致（无机器人标识）；
            需要已开通 im:message.send_as_user 权限（灰度权限，部分企业需管理员在开放平台审批）。
          </Typography.Text>
        </div>
      </Modal>

      {/* 消息查看弹窗 */}
      <Modal
        open={viewing !== null}
        title={
          <span className="break-all">
            <MessageOutlined /> 消息列表：{viewing?.chat_id}
          </span>
        }
        footer={null}
        width={720}
        onCancel={() => setViewing(null)}
      >
        <div className="flex max-h-[60vh] flex-col gap-3 overflow-auto">
          {messages === null && messagesLoading ? (
            <div className="flex h-40 items-center justify-center">
              <Spin />
            </div>
          ) : messages !== null && messages.length === 0 ? (
            <Empty description="该会话暂无消息" />
          ) : (
            messages?.map((msg) => (
              <div
                key={msg.message_id}
                className="rounded border border-(--ant-color-border-secondary) p-2"
              >
                <div className="mb-1 flex items-center gap-2 text-xs text-(--ant-color-text-tertiary)">
                  <Tag
                    color={
                      senderLabel(msg) === "我"
                        ? "blue"
                        : msg.sender_type === "app"
                          ? "default"
                          : "green"
                    }
                    className="mr-0"
                  >
                    {senderLabel(msg)}
                  </Tag>
                  <span>
                    {dayjs(Number(msg.create_time)).format(
                      "YYYY-MM-DD HH:mm:ss",
                    )}
                  </span>
                  <Typography.Text code className="text-xs" ellipsis>
                    {msg.message_id}
                  </Typography.Text>
                </div>
                {msg.msg_type === "text" ? (
                  <p className="m-0 whitespace-pre-wrap break-words text-sm leading-6">
                    {msg.text || (
                      <Tag>
                        {MSG_TYPE_LABELS[msg.msg_type] ?? msg.msg_type}（空）
                      </Tag>
                    )}
                  </p>
                ) : (
                  <p className="m-0 break-all text-sm leading-6 text-(--ant-color-text-tertiary)">
                    [{MSG_TYPE_LABELS[msg.msg_type] ?? msg.msg_type}]{" "}
                    {msg.raw_content.slice(0, 200)}
                    {msg.raw_content.length > 200 ? "..." : ""}
                  </p>
                )}
              </div>
            ))
          )}
          {hasMore && messages !== null && (
            <div className="flex justify-center">
              <Button
                size="small"
                icon={<ArrowDownOutlined />}
                loading={messagesLoading}
                onClick={() =>
                  viewing && void loadMessages(viewing.chat_id, pageToken, true)
                }
              >
                加载更早的消息
              </Button>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
