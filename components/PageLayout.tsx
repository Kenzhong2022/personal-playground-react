"use client";

// 无法服务端化：collapsed 共享状态、antd 交互组件（Menu / Sider / TopNav 弹层）
// 与子组件的路径派生（TopNav / SideNav 内部 usePathname）都要求运行在浏览器。
// 服务端化收益已由数据层（页面级 RSC 取数）与登录分支（proxy 验签）承担。
import { useState } from "react";
import type { ReactNode } from "react";
import { Card, Layout, type CardProps } from "antd";
import TopNav from "./TopNav";
import SideNav from "./SideNav";

const { Content } = Layout;

/**
 * @description 内容区样式控制对象：内容由三层盒子承载，由外到内——
 *   ① 包裹层 div：flex 列布局，flex:1 占满顶栏 / 页头以下的剩余高度
 *   ② 白卡 Card：默认包裹（layout-fill-card 占满高度），不需要时关闭
 *   ③ 卡片 body：白卡的内容区
 *   各键分别对应一层；全部缺省时保持默认的「白卡填充」布局：
 *     - className          → ① 包裹层
 *     - wrapInCard         → ② 是否包裹白卡（默认 true）
 *     - cardClassName      → ② 白卡根节点（追加在 layout-fill-card 之后）
 *     - cardBodyClassName  → ③ 卡片 body
 *     - cardStyles         → ③ 卡片 body 的 antd styles 透传（内联样式）
 */
export type PageContentOptions = {
  /** 包裹层 className，用于自定义样式 */
  className?: string;
  /** 是否包裹白卡（默认 true） */
  wrapInCard?: boolean;
  /** 白卡根节点 className，追加在 layout-fill-card 之后 */
  cardClassName?: string;
  /** 卡片 body className，追加在 layout-fill-card 之后 */
  cardBodyClassName?: string;
  /** 卡片 body 的 antd styles 透传（内联样式） */
  cardStyles?: CardProps["styles"];
};

/**
 * @description 页面骨架：外层左右布局（侧边栏 | 右侧），右侧上下布局（顶栏 / 核心内容 / 页脚）。
 *   需要页头（标题 / 返回按钮）的页面自行组合 PageHeader 传入 header 插槽；
 *   内容区的三层盒子样式通过 content 对象控制（见 PageContentOptions）
 * @param header 页头插槽（可选）：渲染在内容区上方，高度由内容决定，不参与内容区滚动
 * @param content 内容区三层盒子的样式控制（可选，见 PageContentOptions）
 */
export default function PageLayout({
  header,
  children,
  content,
}: {
  header?: ReactNode;
  children: ReactNode;
  content?: PageContentOptions;
}) {
  // 收缩状态放在最外层，顶部按钮控制、侧边栏消费
  const [collapsed, setCollapsed] = useState(false);
  const {
    className,
    wrapInCard = true,
    cardClassName,
    cardBodyClassName,
    cardStyles,
  } = content ?? {};

  return (
    // App 上下文已提升到根级 AntdConfigProvider，这里不再重复包 <App>
    <Layout style={{ minHeight: "100vh" }}>
      <SideNav collapsed={collapsed} />

      {/* 右侧：上下布局（顶栏 / 内容区）。渲染全同步、无悬挂点，整树一次性 flush，
          不需要 Suspense 边界（实测加了也不会出现 fallback） */}
      <Layout style={{ maxHeight: "calc(100vh)" }}>
        <TopNav
          collapsed={collapsed}
          onToggle={() => setCollapsed(!collapsed)}
        />

        <Content
          style={{
            margin: 24,
            flex: 1,
            overflow: "auto",
            // flex 列布局：标题区固定，包裹层 flex:1 占满剩余高度，供子页面 h-full 填充
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* 页头插槽：内容由页面自行组合（PageHeader / 自定义节点），高度随内容收缩 */}
          {header && <div className="shrink-0 self-start">{header}</div>}
          {/* ① 包裹层 */}
          <div className={`flex-1 ${className ?? ""}`}>
            {wrapInCard ? (
              /* ② 白卡：layout-fill-card 占满高度（规则见 globals.css）*/
              <Card
                className={`layout-fill-card ${cardClassName ?? ""}`}
                /* ③ 卡片 body：classNames / styles 透传 */
                classNames={
                  cardBodyClassName ? { body: cardBodyClassName } : undefined
                }
                styles={cardStyles}
              >
                {children}
              </Card>
            ) : (
              children
            )}
          </div>
        </Content>
      </Layout>
    </Layout>
  );
}
