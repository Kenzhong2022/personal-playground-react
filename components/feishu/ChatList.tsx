"use client";

import { useActionState, useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  App as AntApp,
  Button,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "antd";
import {
  DeleteOutlined,
  MessageOutlined,
  PlusOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import type { RegisteredChat } from "@/lib/feishuChat";
import { refreshChats, registerChat, unregisterChat } from "./chatActions";

/**
 * @description 对话列表（ChatsPanel 服务端化后拆出的客户端交互岛）：
 *   展示已登记的私聊对话。登记 ≠ 创建对话——对话在飞书侧早已存在，
 *   「登记对话」是把已有对话纳入本页管理（open_id 换 chat_id 或直接登记
 *   chat_id），表格 render 函数列与弹窗交互不可跨 RSC 边界序列化，必须
 *   留在客户端；数据由父级服务端组件取好后以 props 下发，本组件只负责交互——
 *     刷新     → refreshChats Action 内 refresh() 触发服务端重跑取数
 *     登记对话 → registerChat Action（open_id 模式会真实发出一条初始化消息）
 *     移除登记 → unregisterChat Action（不删除飞书侧聊天记录）
 *     查看对话 → router.push ?chat=<chat_id>，选中会话由 URL 驱动，
 *                服务端父组件按该参数渲染右侧聊天面板（本组件不感知选中态）
 *   「监控」是后续里程碑的行级按钮交互（enable_monitor 字段已预留），
 *   与列表本身解耦
 */

/** @description 登记对话弹窗的模式：① 对方 open_id 换 chat_id ② 直接登记已有 chat_id */
type RegisterMode = "open_id" | "chat_id";

export default function ChatList({ items }: { items: RegisteredChat[] }) {
  const { message } = AntApp.useApp();
  const router = useRouter();
  // 「刷新」按钮 pending 态由 useActionState 托管：Action 内 refresh() 刷新
  // 客户端路由，服务端组件重跑取数后表格自动更新
  const [, refreshAction, refreshing] = useActionState(refreshChats, null);
  // 登记对话弹窗
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerMode, setRegisterMode] = useState<RegisterMode>("open_id");
  const [registerValue, setRegisterValue] = useState("");
  const [registerInitText, setRegisterInitText] = useState("");
  const [registering, setRegistering] = useState(false);

  /** @description 选中会话写入 URL query（服务端组件按 ?chat= 渲染右侧面板） */
  const selectChat = useCallback(
    (chatId: string) => {
      // scroll:false 避免整页跳回顶部；URL 不变（重复点击）时 Next 自动去重
      router.push(
        `/admin/feishu-manager/chats?chat=${encodeURIComponent(chatId)}`,
        { scroll: false },
      );
    },
    [router],
  );

  /** @description 登记对话（列表更新由 Action 内 refresh() 触发，无需手动拉取） */
  const submitRegister = useCallback(async () => {
    setRegistering(true);
    try {
      const result = await registerChat({
        mode: registerMode,
        value: registerValue,
        ...(registerMode === "open_id" && registerInitText.trim()
          ? { initText: registerInitText.trim() }
          : {}),
      });
      if (!result.ok) throw new Error(result.error);
      message.success("对话已登记");
      setRegisterOpen(false);
      setRegisterValue("");
      setRegisterInitText("");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "登记失败");
    } finally {
      setRegistering(false);
    }
  }, [registerMode, registerValue, registerInitText, message]);

  /** @description 移除对话登记（不删除飞书侧聊天记录；右侧面板保持当前会话） */
  const submitUnregister = useCallback(
    async (chatId: string) => {
      try {
        const result = await unregisterChat(chatId);
        if (!result.ok) throw new Error(result.error);
        message.success("已移除登记");
      } catch (err) {
        message.error(err instanceof Error ? err.message : "移除登记失败");
      }
    },
    [message],
  );

  const chatColumns: TableColumnsType<RegisteredChat> = [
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
      width: 90,
      render: (v: string | null) =>
        v ? <Tag color="blue">已初始化</Tag> : <Tag>待初始化</Tag>,
    },
    {
      title: "登记时间",
      dataIndex: "created_at",
      width: 150,
      render: (t: string) => (t ? dayjs(t).format("YYYY-MM-DD HH:mm") : "-"),
    },
    {
      title: "操作",
      key: "action",
      width: 200,
      fixed: "right",
      render: (_, record) => (
        <Space size={4}>
          <Button
            size="small"
            icon={<MessageOutlined />}
            onClick={() => selectChat(record.chat_id)}
          >
            查看对话
          </Button>
          <Popconfirm
            title="移除该对话登记？"
            description="仅移除登记记录，不影响飞书侧聊天记录"
            onConfirm={() => void submitUnregister(record.chat_id)}
          >
            <Button size="small" danger icon={<DeleteOutlined />}>
              移除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center justify-between">
        <Space>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={refreshing}
            onClick={() => refreshAction()}
          >
            刷新
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setRegisterMode("open_id");
              setRegisterValue("");
              setRegisterInitText("");
              setRegisterOpen(true);
            }}
          >
            登记对话
          </Button>
        </Space>
      </div>
      <Table<RegisteredChat>
        rowKey={(r) => r.chat_id}
        columns={chatColumns}
        dataSource={items}
        // scroll.x 是 fixed 列生效的前提：容器不足 850px 时出横向滚动条，
        // 足够宽时 chat_id / 对方 open_id 两个无定宽列弹性吸收剩余空间
        scroll={{ x: 850 }}
        pagination={{ hideOnSinglePage: true, showSizeChanger: false }}
        locale={{
          emptyText: (
            <Empty description="还没有登记对话，点左上角「登记对话」" />
          ),
        }}
      />

      {/* 登记对话弹窗 */}
      <Modal
        open={registerOpen}
        title="登记对话"
        okText="登记"
        cancelText="取消"
        confirmLoading={registering}
        okButtonProps={{ disabled: !registerValue.trim() }}
        onOk={() => void submitRegister()}
        onCancel={() => setRegisterOpen(false)}
      >
        <div className="flex flex-col gap-3">
          <Radio.Group
            value={registerMode}
            onChange={(e) => setRegisterMode(e.target.value as RegisterMode)}
          >
            <Radio.Button value="open_id">对方 open_id</Radio.Button>
            <Radio.Button value="chat_id">已有 chat_id</Radio.Button>
          </Radio.Group>
          {registerMode === "open_id" ? (
            <>
              <Input
                placeholder="ou_xxxx（对方 open_id，以 ou_ 开头）"
                value={registerValue}
                onChange={(e) => setRegisterValue(e.target.value)}
              />
              <Input.TextArea
                placeholder="初始化消息内容（可选，默认发送固定接入提示；该消息会以你的身份真实发出）"
                autoSize={{ minRows: 2, maxRows: 4 }}
                value={registerInitText}
                onChange={(e) => setRegisterInitText(e.target.value)}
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
                value={registerValue}
                onChange={(e) => setRegisterValue(e.target.value)}
              />
              <Typography.Text type="secondary" className="text-xs">
                登记前会先试拉 1
                条消息验证会话有效、当前授权可读；不发送任何消息。
              </Typography.Text>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
