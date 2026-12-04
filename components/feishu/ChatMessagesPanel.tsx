"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  App as AntApp,
  Avatar,
  Button,
  Empty,
  Input,
  Result,
  Spin,
  Typography,
} from "antd";
import {
  ArrowUpOutlined,
  MessageOutlined,
  SendOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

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

/** @description 消息接口响应（error 字段仅失败时存在） */
type MessagesResponse = {
  items?: ChatMessage[];
  page_token?: string;
  has_more?: boolean;
  error?: string;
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

/** @description 同发送人消息间隔超过该毫秒数时插入居中时间分隔行 */
const TIME_SPLIT_MS = 5 * 60 * 1000;

/**
 * @description 会话消息面板（对话管理右侧常驻卡片，仿飞书聊天布局）：
 *   对方消息左对齐灰气泡、本人消息右对齐主色气泡，同发送人连续消息分组
 *   紧凑展示（组首才带头像），间隔超 5 分钟插入居中时间行；
 *   底部发送框以本人身份真实发送，成功后本地追加气泡；
 *   会话切换由父层 key={chatId} 驱动重挂载，打开时拉取第一页
 *   （最新在前，展示时反转正序），「加载更早」向顶部续拉；
 *   未选择会话时以 Result 提示先在左侧表格选择
 * @param chatId 当前会话 id；null 表示未选择（展示 Result 提示）
 * @param ownerOpenId 登记行的 owner_open_id，用于判定「我」的气泡方向
 * @param targetOpenId 对方 open_id（顶栏展示；未记录时回退显示 chat_id）
 */
export default function ChatMessagesPanel({
  chatId,
  ownerOpenId,
  targetOpenId,
}: {
  chatId: string | null;
  ownerOpenId: string | null;
  targetOpenId: string | null;
}) {
  const { message } = AntApp.useApp();
  // 消息列表（保持接口的「最新在前」顺序，展示时反转成正序聊天流）
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [pageToken, setPageToken] = useState("");
  const [hasMore, setHasMore] = useState(false);
  // 在途请求控制器：新请求发起前 abort 上一个，effect 清理函数兜底取消
  const abortRef = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  // 发送框草稿与在途标记
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  // 滚动意图标记：首屏与发送后滚到底部，向顶部续拉历史时不滚动
  const scrollBottomRef = useRef(false);
  // 续拉滚动锚点：prepend 让视口上方内容增高，浏览器原生锚定在 flex 容器内
  // 失效，commit 后按高度差补偿 scrollTop，阅读位置保持不动
  const scrollAnchorRef = useRef<{ top: number; height: number } | null>(null);

  /**
   * @description 拉取会话消息：官方取消方式——发起前 abort 上一个在途请求
   *   （AbortController），被取消的请求静默吞掉 AbortError
   * @param targetChatId 目标会话 id（与 prop 区分，供回调闭包内使用）
   * @param pageToken 翻页游标（飞书接口的 page_token）：首页传 ""，翻页带上次返回值
   * @param append true=向顶部续拉更早的消息（追加），false=整列表替换
   */
  const loadMessages = useCallback(
    async (targetChatId: string, pageToken: string, append: boolean) => {
      if (!append) scrollBottomRef.current = true;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      try {
        const query = new URLSearchParams({ chatId: targetChatId });
        if (pageToken) query.set("pageToken", pageToken);
        const res = await fetch(
          `/api/admin/feishu-chat?type=messages&${query.toString()}`,
          { signal: controller.signal },
        );
        const data = (await res.json()) as MessagesResponse;
        if (!res.ok) throw new Error(data?.error ?? "拉取消息失败");
        const items = Array.isArray(data.items) ? data.items : [];
        // 续拉前记录滚动锚点（视口位置 + 总高度），供渲染后补偿
        scrollAnchorRef.current =
          append && listRef.current
            ? {
                top: listRef.current.scrollTop,
                height: listRef.current.scrollHeight,
              }
            : null;
        // 更早的分页追加到尾部：存储约定「头部=最新」，越老越靠后
        // （第一页最老的时间戳 > 新页最新，全局保持递减，reverse 展示才成立）
        setMessages((prev) => (append && prev ? [...prev, ...items] : items));
        setPageToken(data.page_token ?? "");
        setHasMore(data.has_more === true);
      } catch (err) {
        // 被新请求取代 / 卸载取消：静默返回，不弹错、不清状态
        if ((err as Error)?.name !== "AbortError") {
          message.error(err instanceof Error ? err.message : "拉取消息失败");
          if (!append) setMessages([]);
        }
      } finally {
        // 旧请求的 finally 不得干扰新请求的 loading 态
        if (abortRef.current === controller) setLoading(false);
      }
    },
    [message],
  );

  useEffect(() => {
    if (!chatId) return;
    // 挂载拉取属于外部数据同步；loading 置位是同步发生的
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMessages(chatId, "", false);
    // 卸载 / 重挂时取消在途请求：响应不会被消费，双跑天然幂等
    return () => abortRef.current?.abort();
  }, [chatId, loadMessages]);

  // 消息渲染后按滚动意图执行：滚底（首屏 / 发送）或锚点补偿（续拉不跳动）
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (scrollBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      scrollBottomRef.current = false;
      scrollAnchorRef.current = null;
      return;
    }
    const anchor = scrollAnchorRef.current;
    if (anchor) {
      // 新内容插入视口上方：把增高的高度差补回 scrollTop，视口钉在原消息上
      el.scrollTop += el.scrollHeight - anchor.height;
      scrollAnchorRef.current = null;
    }
  }, [messages]);

  /** @description 以本人身份向当前会话发送文本消息（发送人 = 你的飞书账号） */
  const submitSend = useCallback(async () => {
    const content = input.trim();
    if (!chatId || !content || sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/admin/feishu-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", chatId, text: content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "发送失败");
      // 本地把新消息插入头部：存储约定「最新在前」，新发出的消息即最新的
      // 那条；展示时反转成正序聊天流，它自然落在底部，无需重新拉取
      const sent: ChatMessage = {
        message_id: (data.message_id as string) || `local-${Date.now()}`,
        msg_type: "text",
        create_time: (data.create_time as string) || String(Date.now()),
        sender_id: ownerOpenId,
        sender_id_type: "open_id",
        sender_type: "user",
        text: content,
        raw_content: JSON.stringify({ text: content }),
      };
      scrollBottomRef.current = true;
      setMessages((prev) => [sent, ...(prev ?? [])]);
      setInput("");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "发送失败");
    } finally {
      setSending(false);
    }
  }, [chatId, input, message, ownerOpenId, sending]);

  // 未选择会话：占位提示（父层仍渲染卡片骨架，保持左右布局稳定）
  if (!chatId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Result
          icon={<MessageOutlined />}
          title="尚未选择会话"
          subTitle="在左侧表格点击「查看对话」，拉取该会话的飞书聊天记录"
        />
      </div>
    );
  }

  const isMine = (msg: ChatMessage) =>
    msg.sender_id_type === "open_id" &&
    !!msg.sender_id &&
    msg.sender_id === ownerOpenId;

  const ordered = [...(messages ?? [])].reverse();

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden">
      {/* 顶栏：对方信息（未记录对方 open_id 时回退显示会话 id） */}
      <div className="flex shrink-0 items-center gap-2 border-b border-(--ant-color-border-secondary) pb-2">
        <Avatar size={32} style={{ background: "var(--ant-color-success)" }}>
          对
        </Avatar>
        <div className="min-w-0">
          <Typography.Text code ellipsis className="block">
            {targetOpenId ?? chatId}
          </Typography.Text>
        </div>
      </div>

      {/* 消息流：仿飞书布局（对方居左灰气泡 / 本人居右主色气泡 / 应用居左带标识） */}
      <div
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-1"
      >
        {hasMore && messages !== null && (
          <div className="flex justify-center pb-1">
            <Button
              size="small"
              icon={<ArrowUpOutlined />}
              loading={loading}
              onClick={() => void loadMessages(chatId, pageToken, true)}
            >
              加载更早的消息
            </Button>
          </div>
        )}
        {messages === null && loading ? (
          <div className="flex flex-1 items-center justify-center">
            <Spin />
          </div>
        ) : messages !== null && messages.length === 0 ? (
          <div className="flex flex-1 items-center justify-center">
            <Empty description="该会话暂无消息" />
          </div>
        ) : (
          ordered.map((msg, i) => {
            const prev = ordered[i - 1];
            const mine = isMine(msg);
            const isApp = msg.sender_type === "app";
            const groupStart =
              !prev ||
              prev.sender_id !== msg.sender_id ||
              prev.sender_type !== msg.sender_type;
            const showTime =
              !prev ||
              Number(msg.create_time) - Number(prev.create_time) >
                TIME_SPLIT_MS;
            const label = MSG_TYPE_LABELS[msg.msg_type] ?? msg.msg_type;
            const bodyText =
              msg.msg_type === "text"
                ? msg.text || `${label}（空）`
                : `[${label}] ${msg.raw_content.slice(0, 200)}${
                    msg.raw_content.length > 200 ? "..." : ""
                  }`;
            const avatar = isApp ? (
              <Avatar
                size={28}
                style={{ background: "var(--ant-color-text-quaternary)" }}
              >
                应
              </Avatar>
            ) : mine ? (
              <Avatar
                size={28}
                style={{ background: "var(--ant-color-primary)" }}
              >
                我
              </Avatar>
            ) : (
              <Avatar
                size={28}
                style={{ background: "var(--ant-color-success)" }}
              >
                对
              </Avatar>
            );
            const bubble = `rounded-lg px-3 py-1.5 text-sm leading-6 ${
              mine
                ? "bg-(--ant-color-primary) text-white"
                : "bg-(--ant-color-fill-tertiary)"
            } whitespace-pre-wrap break-words`;
            return (
              <div key={msg.message_id}>
                {showTime && (
                  <div className="py-1 text-center text-xs text-(--ant-color-text-quaternary)">
                    {dayjs(Number(msg.create_time)).format("M月D日 HH:mm")}
                  </div>
                )}
                {mine ? (
                  <div className="flex items-start justify-end gap-2">
                    <div className={`${bubble} max-w-[80%]`}>{bodyText}</div>
                    {groupStart ? avatar : <div className="w-7 shrink-0" />}
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    {groupStart ? avatar : <div className="w-7 shrink-0" />}
                    <div className={`${bubble} max-w-[80%]`}>{bodyText}</div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 发送框：Enter 发送 / Shift+Enter 换行，消息以你的身份真实发出 */}
      <div className="flex shrink-0 items-end gap-2 border-t border-(--ant-color-border-secondary) pt-2">
        <Input.TextArea
          value={input}
          placeholder="以你的身份发送（Enter 发送，Shift+Enter 换行）"
          autoSize={{ minRows: 1, maxRows: 4 }}
          onChange={(e) => setInput(e.target.value)}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault();
              void submitSend();
            }
          }}
        />
        <Button
          type="primary"
          icon={<SendOutlined />}
          loading={sending}
          disabled={!input.trim()}
          onClick={() => void submitSend()}
        />
      </div>
    </div>
  );
}
