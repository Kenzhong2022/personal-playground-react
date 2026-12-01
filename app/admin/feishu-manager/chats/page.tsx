"use client";

import { Button, Result, Spin } from "antd";
import { CloudOutlined, CloudServerOutlined } from "@ant-design/icons";
import PageLayout from "@/components/PageLayout";
import ChatMonitorPanel from "@/components/feishu/ChatMonitorPanel";
import { useFeishuAuthGate } from "@/components/feishu/useFeishuAuthGate";

/**
 * @description 对话管理（飞书管理子页，路由 /admin/feishu-manager/chats）：
 *   承载私聊监控面板——登记一对一私聊会话（chat_id）、按会话查看历史消息、
 *   以本人身份代发消息；未授权时展示「去授权」（与文档管理子页共用同一
 *   OAuth 流程，授权回调固定跳回文档管理页，完成后切回本页即可）
 */

function FeishuChatsContent() {
  // 授权状态查询 + 「去授权」发起 OAuth（与文档管理子页共用钩子）
  const { authorized, authorizing, startAuth } = useFeishuAuthGate();

  if (authorized === null) {
    return (
      <PageLayout>
        <div className="flex h-64 items-center justify-center">
          <Spin description="正在检查授权状态..." />
        </div>
      </PageLayout>
    );
  }

  if (!authorized) {
    return (
      <PageLayout>
        <Result
          icon={<CloudServerOutlined />}
          title="尚未授权飞书"
          subTitle="授权后可登记私聊会话并查看 / 发送消息（需要 IM 消息读取与代发权限）"
          extra={
            <Button
              type="primary"
              icon={<CloudOutlined />}
              loading={authorizing}
              onClick={() => void startAuth()}
            >
              去授权
            </Button>
          }
        />
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <ChatMonitorPanel />
    </PageLayout>
  );
}

export default function AdminFeishuChatsPage() {
  return <FeishuChatsContent />;
}
