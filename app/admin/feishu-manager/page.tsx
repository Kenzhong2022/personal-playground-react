import { redirect } from "next/navigation";

// 飞书管理默认进入文档管理（对话管理见 /admin/feishu-manager/chats）
export default function AdminFeishuManagerIndexPage() {
  redirect("/admin/feishu-manager/docs");
}
