"use client";

import { useState } from "react";
import { Layout, Menu, theme } from "antd";
import { usePathname, useRouter } from "next/navigation";
import { canLeavePage } from "@/lib/leave-guard";
import {
  findActiveLeaf,
  flattenSideNav,
  getActiveSection,
  type SideNavItem,
} from "./navConfig";
import { useSessionUser } from "./SessionProvider";

/**
 * @description 分组是否涵盖当前路径：分组 key 与子路由无前缀关系
 *              （如题库中心 → /admin/problems），按「分组下任一叶子命中」判定
 */
function groupCoversPath(item: SideNavItem, pathname: string): boolean {
  return flattenSideNav(item.children ?? []).some((leaf) =>
    pathname.startsWith(leaf.key),
  );
}

/**
 * @description 侧边栏：按当前路径解析所属一级分区并渲染其 sideNav 菜单树
 *              （叶子为路由项，带 children 的项渲染为可展开的子菜单）；
 *              选中与自动展开以叶子路由为准
 * @param collapsed 收缩状态，由顶部导航传入
 */
export default function SideNav({ collapsed }: { collapsed: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  // 顶部导航 → 侧边栏的绑定关系自包含：与 TopNav 用同一纯函数解析同一 pathname，
  // 所得分区一致（当前激活的叶子由下方按 URL 最长前缀匹配决定）
  const activeSection = getActiveSection(pathname);
  // 树内按 URL 最长前缀匹配，得到当前激活的叶子（选中高亮即它的 key）
  const activeLeaf = findActiveLeaf(activeSection.sideNav, pathname);
  // 深链进入子菜单时自动展开对应父项（按分组内叶子路由命中判定）
  const [openKeys, setOpenKeys] = useState<string[]>(() =>
    activeSection.sideNav
      .filter(
        (item) => item.children?.length && groupCoversPath(item, pathname),
      )
      .map((item) => item.key),
  );
  // 站内导航进入新的子菜单范围时追加展开，已手动折叠的不强开；
  // 路径是派生源，按 React「渲染期调整派生状态」模式同步，避免 effect 级联渲染
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    const next = new Set(openKeys);
    for (const item of activeSection.sideNav) {
      if (item.children?.length && groupCoversPath(item, pathname)) {
        next.add(item.key);
      }
    }
    setOpenKeys([...next]);
  }
  // 登录态由根布局服务端验签后经 Context 下发，SSR 首屏即真实用户
  const user = useSessionUser();
  const { token } = theme.useToken();

  return (
    <Layout.Sider
      theme="light"
      trigger={null}
      collapsible
      collapsed={collapsed}
      width={200}
    >
      <div style={{ height: "100vh" }}>
        {/* 侧边栏顶部占位条：与顶栏同高，底部分割线对齐 TopNav 的底边 */}
        <div
          style={{
            height: 64,
            borderRight: `${0.1}px ${token.lineType} ${token.colorBorder}`,
            display: "flex",
            alignItems: "center",
            padding: "0 12px",
            overflow: "hidden",
          }}
        >
          {/* 用户注册邮箱 */}
          <span
            style={{
              marginLeft: 8,
              whiteSpace: "nowrap",
              textOverflow: "ellipsis",
              overflow: "hidden",
            }}
          >
            {user?.email ?? "用户"}
          </span>
        </div>
        <Menu
          // key 变化时重建菜单，避免上一组菜单的选中态与展开态残留
          key={activeSection.key}
          theme="light"
          mode="inline"
          selectedKeys={activeLeaf ? [activeLeaf.key] : []}
          openKeys={collapsed ? [] : openKeys}
          onOpenChange={(keys) => setOpenKeys([...keys])}
          items={activeSection.sideNav}
          onClick={({ key }) => {
            // 叶子 key 均为路由路径；分组父项点击只展开/收起，不跳转
            if (!key.startsWith("/")) return;
            // 当前页注册了离开守卫（如通话房间）时先确认再跳转
            void canLeavePage().then((ok) => {
              if (ok) router.push(key);
            });
          }}
        />
      </div>
    </Layout.Sider>
  );
}
