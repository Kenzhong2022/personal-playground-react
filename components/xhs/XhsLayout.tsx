import type { CSSProperties, ReactNode } from "react";
import { Plus } from "@icon-park/react";

/**
 * @description 小红书手机端布局壳（375×667 视口）：上中下三段——顶部栏按场景
 *   可选（首页场景传入）、中间为绝对定位的内容容器（屏幕内滚动）、底部 Tab 栏
 *   所有场景常驻。颜色全部取自 antd 主题 CSS 变量
 */

/** @description 底部 Tab：所有场景共用；icon 存在时仅展示 icon（如发布胶囊按钮），否则展示 label；style 自定义覆盖默认样式 */
type XhsTab = {
  key: string;
  label: string;
  icon?: ReactNode;
  style?: CSSProperties;
};

const XHS_TABS: XhsTab[] = [
  { key: "home", label: "首页" },
  // 市集 Tab
  { key: "market", label: "市集" },
  {
    key: "publish",
    label: "发布",
    // 发布 Tab：IconPark 双色加号图标（几何对称，构造上即居中，不依赖字体字形）
    icon: <Plus theme="two-tone" size={24} fill={["#fff", "#2F88FF"]} />,
    style: {
      height: "100%",
      backgroundColor: "var(--ant-color-primary)",
      // clip-path 裁剪背景间接形成圆角：inset 距离与 padding 对应，裁出的即内容区胶囊，圆角 12px 直接生效
      clipPath: "inset(8px 16px round 12px)",
      padding: "8px 16px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    },
  },
  // 消息 Tab
  { key: "message", label: "消息" },
  { key: "profile", label: "我" },
];

interface XhsLayoutProps {
  /** @description 顶部栏（仅首页等需要的场景传入；不传时中间容器顶到屏幕顶） */
  topBar?: ReactNode;
  /** @description 中间场景内容（屏幕内滚动） */
  children: ReactNode;
  /** @description 当前激活的底部 Tab */
  activeTab: string;
  onTabChange: (key: string) => void;
}

export default function XhsLayout({
  topBar,
  children,
  activeTab,
  onTabChange,
}: XhsLayoutProps) {
  return (
    <div className="relative h-[667px] w-[375px] overflow-hidden rounded-[2rem] border-8 border-(--ant-color-bg-mask) bg-(--ant-color-bg-container) shadow-[var(--ant-box-shadow-card)]">
      {/* 顶部栏：按场景传入，首页场景显示 */}
      {topBar && (
        <header className="flex h-12 items-center justify-between border-b border-(--ant-color-border-secondary) px-4">
          {topBar}
        </header>
      )}
      {/* 中间内容：绝对定位容器，顶部栏存在时避开其高度，底部永远避开 Tab 栏 */}
      <main
        className={`absolute inset-x-0 bottom-12 overflow-y-auto ${
          topBar ? "top-12" : "top-0"
        }`}
      >
        {children}
      </main>
      {/* 底部 Tab 栏：所有场景常驻 */}
      <footer className="absolute inset-x-0 bottom-0 flex h-12 border-t border-(--ant-color-border-secondary) bg-(--ant-color-bg-container)">
        {XHS_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            style={tab.style}
            onClick={() => onTabChange(tab.key)}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
              activeTab === tab.key
                ? "text-(--ant-color-primary)"
                : "text-(--ant-color-text-tertiary)"
            }`}
          >
            {tab.icon ?? tab.label}
          </button>
        ))}
      </footer>
    </div>
  );
}
