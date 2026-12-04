import { Button, Result } from "antd";
import { cookies } from "next/headers";
import PageLayout from "@/components/PageLayout";
import DocsContent from "@/components/feishu/DocsContent";
import { getFeishuAuthState } from "@/lib/feishuAuth";

/**
 * @description 文档管理（飞书管理子页，路由 /admin/feishu-manager/docs，服务端组件）：
 *   SSR 直查授权状态并分流——已授权渲染文档列表交互岛（DocsContent：云盘 /
 *   Wiki 两 Tab 逐层导航、统计、分享、AI 总结与定时任务；列表数据仍由交互岛
 *   按需 fetch 转发层，属交互触发的二次加载，不属于首屏取数）；未授权展示
 *   「去授权」，按钮为纯 <a> 链接，指向 oauth-start 的 redirect 模式（点击时
 *   现场生成授权链接并 302 跳飞书，state 时效不因页面停留而过期）；
 *   授权状态查询失败按未授权兜底。
 *   ?feishu_auth=ok|fail 为 OAuth 回调结果标志（回调路由 302 回本页时携带）：
 *   服务端读取后透传 DocsContent 弹提示并还原干净 URL。
 *   与对话管理子页共用同一 OAuth 流程
 */
export default async function FeishuDocsPage({
  searchParams,
}: {
  searchParams: Promise<{ feishu_auth?: string | string[] | undefined }>;
}) {
  // OAuth 回调结果标志：Next 16 的 searchParams 是 Promise，须 await；
  // 只认 ok | fail 两个值，其余一律视为无标志
  const raw = (await searchParams).feishu_auth;
  const feishuAuth = raw === "ok" || raw === "fail" ? raw : null;
  // next/headers 的 cookies 仅服务端可读；拼接成请求头等价的字符串传给 lib
  const cookie = (await cookies()).toString() || null;
  const state = await getFeishuAuthState(cookie);
  // 查询失败（ok=false）一律按未授权处理，与原客户端钩子的 catch 行为一致
  const authorized = state.ok && state.data;

  // 未授权门禁页：antd 内置 status 图标 + 纯 <a> 链接按钮（服务端组件不直接
  // import @ant-design/icons——其入口桶文件无 "use client"，会在服务端求值
  // 而报 createContext 错误）
  const gate = (
    <Result
      status="warning"
      title="尚未授权飞书"
      subTitle="授权后可查看你飞书账号的云盘文档与 Wiki 文档库列表（仅只读权限）"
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

  // 唯一决策点：已授权渲染文档列表交互岛，未授权回落到门禁页
  return (
    <PageLayout>
      {authorized ? <DocsContent feishuAuth={feishuAuth} /> : gate}
    </PageLayout>
  );
}
