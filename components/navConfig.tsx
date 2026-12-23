import type { ReactNode } from "react";
import {
  ApiOutlined,
  AppstoreOutlined,
  BgColorsOutlined,
  BookOutlined,
  CloudOutlined,
  CodeOutlined,
  DeepSeekFilled,
  DashboardOutlined,
  FileImageOutlined,
  HeartOutlined,
  MessageOutlined,
  MobileOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  SafetyOutlined,
  ScissorOutlined,
  SettingOutlined,
  TeamOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { NewLark } from "@icon-park/react";

/**
 * @description 侧边栏菜单节点（二级 / 三级及更深统一此结构）：叶子项 key 即目标
 *              路由；带 children 的节点是分组，自身不可跳转、点击展开子级
 *              （key 只需唯一、不对应真实路由）
 */
export type SideNavItem = {
  key: string;
  label: string;
  /** 顶部导航弹出面板里的说明文案 */
  description?: string;
  icon?: ReactNode;
  /** 子级菜单：分组子项，可继续嵌套分组或叶子 */
  children?: SideNavItem[];
};

/**
 * @description 一级导航项 = 顶部导航分区：key 为模块路由前缀，命中即决定顶部导航
 *              高亮并挂载其侧边栏菜单树；树内当前激活的叶子由 SideNav 按 URL
 *              最长前缀匹配决定
 */
export type NavSection = {
  key: string;
  label: string;
  icon?: ReactNode;
  /** 该模块的侧边栏菜单树 */
  sideNav: SideNavItem[];
};

/**
 * @description 展开侧边栏菜单树的所有叶子节点（跳过带 children 的分组层）：
 *              侧边栏选中匹配、顶部弹出面板平铺展示都以叶子为准
 */
export function flattenSideNav(children: SideNavItem[]): SideNavItem[] {
  return children.flatMap((child) =>
    child.children?.length ? flattenSideNav(child.children) : [child],
  );
}

/**
 * @description 在侧边栏菜单树中找到当前路径激活的叶子（最长前缀命中）：
 *              树内匹配 URL → 得到当前叶子节点，匹配不上返回 undefined。
 *              侧边栏选中高亮与顶部弹出面板高亮共用此判定
 */
export function findActiveLeaf(
  sideNav: SideNavItem[],
  pathname: string,
): SideNavItem | undefined {
  return flattenSideNav(sideNav)
    .filter((leaf) => pathname.startsWith(leaf.key))
    .sort((a, b) => b.key.length - a.key.length)[0];
}

/**
 * 一级导航配置（导航层级模型：顶部导航 → sideNav 菜单树 → 路由叶子）
 *
 * 约定：侧边栏叶子统一使用真实子路由（如 /CodeAgent/problems、/admin/users），
 * 不再用 ?tab= 查询参数——子路由支持嵌套深链（/admin/users/[id]）、
 * 按路由分包与 middleware 前缀守卫；各模块根路径（/problems 等）重定向到默认子页
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    key: "/colors",
    label: "色系",
    icon: <BgColorsOutlined />,
    sideNav: [
      {
        // 子项 key 不能与分组 key 相同：antd Menu 内部按 key 建扁平映射，重复会互相覆盖
        key: "/colors/preview",
        label: "色系预览",
        description: "antd 主题颜色 token 预览",
        icon: <BgColorsOutlined />,
      },
    ],
  },
  {
    key: "/css-vars",
    label: "CSS 变量",
    icon: <ApiOutlined />,
    sideNav: [
      {
        key: "/css-vars/preview",
        label: "CSS 变量",
        description: "antd 生成的 --ant-* CSS 变量浏览器",
        icon: <ApiOutlined />,
      },
    ],
  },
  {
    key: "/CodeAgent",
    label: "CodeAgent",
    icon: <AppstoreOutlined />,
    sideNav: [
      {
        key: "/CodeAgent/home",
        label: "首页",
        description: "CodeAgent 总览与快捷入口",
        icon: <AppstoreOutlined />,
      },
      {
        key: "/CodeAgent/problems",
        label: "题库",
        description: "选择题目进入在线练习",
        icon: <CodeOutlined />,
      },
      {
        key: "/CodeAgent/assistant",
        label: "智能助手",
        description: "获取代码提示与建议",
        icon: <DeepSeekFilled />,
      },
      {
        key: "/CodeAgent/playground",
        label: "快速执行",
        description: "临时执行简单代码脚本（多语言沙箱）",
        icon: <PlayCircleOutlined />,
      },
    ],
  },
  {
    // Cloudflare RealtimeKit：实时视频 / 音频应用域（通话预设 + 视频通话）
    key: "/realtimekit",
    label: "Cloudflare RealtimeKit",
    icon: <VideoCameraOutlined />,
    sideNav: [
      {
        key: "/realtimekit/presets",
        label: "通话预设",
        description: "RealtimeKit 预设与权限管理（会中角色能力配置）",
        icon: <ApiOutlined />,
      },
      {
        key: "/realtimekit/meeting",
        label: "视频通话",
        description: "创建 1v1 视频 / 语音通话会议并邀请对方",
        icon: <VideoCameraOutlined />,
      },
    ],
  },
  {
    // 小红书：一级导航分区，侧边栏目前仅一个「客户端」叶子
    key: "/xhs",
    label: "小红书",
    icon: <HeartOutlined />,
    sideNav: [
      {
        key: "/xhs/client",
        label: "客户端",
        description: "小红书客户端功能（规划中）",
        icon: <MobileOutlined />,
      },
    ],
  },
  {
    key: "/admin",
    label: "后台管理中心",
    icon: <SettingOutlined />,
    sideNav: [
      {
        key: "/admin/dashboard",
        label: "仪表盘",
        description: "后台运营数据总览（规划中）",
        icon: <DashboardOutlined />,
      },
      {
        // 三级菜单：父项为分组不可跳转，点击展开子级；分组 key 不与子项重复
        // （antd Menu 按 key 扁平建映射），也不对应真实路由（点击只展开）
        key: "/admin/problem-center",
        label: "题库中心",
        description: "题库与提交记录管理（题目增删改查 / 用户提交维护）",
        icon: <BookOutlined />,
        children: [
          {
            key: "/admin/problems",
            label: "题目管理",
            description: "题库浏览与增删改查，按数据集筛选",
            icon: <BookOutlined />,
          },
          {
            key: "/admin/submissions",
            label: "提交管理",
            description: "所有用户的提交记录查看与维护",
            icon: <BookOutlined />,
          },
        ],
      },
      {
        key: "/admin/users",
        label: "用户管理",
        description: "账号信息管理（规划中）",
        icon: <TeamOutlined />,
      },
      {
        key: "/admin/roles",
        label: "角色管理",
        description: "角色与权限管理（规划中）",
        icon: <SafetyOutlined />,
      },
      {
        key: "/admin/media",
        label: "媒体管理",
        description: "Supabase Storage 媒体资源增删改查（图片 / 视频 / 音频）",
        icon: <PictureOutlined />,
      },
      {
        key: "/admin/xhs-posts",
        label: "帖子管理",
        description: "小红书帖子增删改查（封面可复用媒体管理公开链接）",
        icon: <FileImageOutlined />,
      },
      {
        // 三级菜单：父项为分组不可跳转，点击展开子级；模块根路径重定向到默认子页
        key: "/admin/feishu-manager",
        label: "飞书管理",
        description: "飞书云盘 / Wiki 文档与私聊会话管理（OAuth 授权）",
        icon: <NewLark theme="outline" fill="#333" />,
        children: [
          {
            key: "/admin/feishu-manager/docs",
            label: "文档管理",
            description: "以用户身份查看飞书云盘与 Wiki 文档列表（OAuth 授权）",
            icon: <CloudOutlined />,
          },
          {
            key: "/admin/feishu-manager/chats",
            label: "对话管理",
            description: "私聊监控：登记私聊会话、查看消息、以本人身份代发",
            icon: <MessageOutlined />,
          },
        ],
      },
      {
        key: "/admin/matting",
        label: "在线抠图",
        description: "在线图片抠图（Workers AI · bria/remove-background）",
        icon: <ScissorOutlined />,
      },
    ],
  },
];

// 顶部导航高亮只由第一层决定：模块所有子路由都挂在分区 key 前缀下，前缀命中
// 即归属该分区并挂载其 sideNav；当前激活的叶子菜单项由 SideNav 在树内按 URL
// 最长前缀匹配。找不到时默认第一个
export function getActiveSection(pathname: string): NavSection {
  return (
    NAV_SECTIONS.find((section) => pathname.startsWith(section.key)) ??
    NAV_SECTIONS[0]
  );
}
