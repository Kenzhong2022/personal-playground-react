import { redirect } from "next/navigation";

// 小红书默认进入客户端（子菜单唯一项）
export default function XhsIndexPage() {
  redirect("/xhs/client");
}
