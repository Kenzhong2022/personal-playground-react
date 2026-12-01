"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  App as AntApp,
  Breadcrumb,
  Button,
  Col,
  Empty,
  Input,
  Modal,
  Result,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
  Tooltip,
  type TableColumnsType,
} from "antd";
import { ArrowUpOutlined, BarChartOutlined, ClockCircleOutlined, CloudOutlined, CloudServerOutlined, EyeOutlined, FolderOpenOutlined, MessageOutlined, ReloadOutlined, RobotOutlined, SearchOutlined, ShareAltOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import PageLayout from "@/components/PageLayout";
import ChatMonitorPanel from "@/components/feishu/ChatMonitorPanel";
import ScheduleModal, { MODEL_OPTIONS } from "./ScheduleModal";
import type { ScheduleItem } from "@/components/feishu/ScheduleList";

/**
 * @description 飞书管理：以登录用户身份（user_access_token）查看飞书数据。
 *   Tabs 切换「云盘文档」/「Wiki 文档」/「私聊监控」；云盘与 Wiki 采用
 *   面包屑 + 逐层进入的导航（「查看文件夹/进入」替换表格内容为该层直属子级，
 *   面包屑与「返回上一层」回退任意层），不再使用展开树懒加载；
 *   未授权时展示「去授权」，授权走 oauth-start 生成链接 → 飞书授权 →
 *   回调路由换 token 落库 → 跳回本页
 */

/** @description 云盘文件（/drive/v1/files 清单 + metas/batch_query 补链接，owner 过滤为本人） */
type DriveItem = {
  name: string;
  /** 官方枚举：folder / docx / sheet / bitable / file / mindnote */
  type: string;
  token: string;
  /** 清单接口不保证返回 url（folder 类型必然为空）；后端已尽力批量补全 */
  url: string | null;
  owner_id: string;
  parent_token: string;
  created_time: string;
  modified_time: string;
  /** 页面注入：该行所属列表是否命中后端 2 分钟缓存（数据列标记用） */
  _cached?: boolean;
};

/** @description Wiki 节点（/wiki/list 顶层 + /wiki/nodes 懒加载直属子节点） */
type WikiNode = {
  node_token: string;
  obj_token: string | null;
  obj_type: string | null;
  title: string;
  has_child: boolean;
  space_id: string;
  /** 页面注入：该行所属列表是否命中后端 2 分钟缓存（数据列标记用） */
  _cached?: boolean;
};

const DRIVE_TYPE_LABELS: Record<string, string> = {
  docx: "文档",
  sheet: "表格",
  file: "文件",
  folder: "文件夹",
  bitable: "多维表格",
  mindnote: "思维笔记",
};

/** 云盘清单里支持流量统计的类型（folder/file 不支持，不渲染统计按钮） */
const STATS_DRIVE_TYPES = ["docx", "doc", "sheet", "bitable", "mindnote"];

/** @description 行对应的源文档链接（「分享」按钮复制用）：
 *  wiki 用节点通用链接（feishu.cn/wiki/node_token，打开后自动重定向到
 *  所在租户域名）；云盘优先用清单接口补全的 url，缺失时按官方链接格式
 *  构造（folder 在 metas 补链中必然为空，走 drive/folder 路径格式） */
function sourceLinkOf(record: WikiNode | DriveItem): string | null {
  if ("node_token" in record) {
    return `https://www.feishu.cn/wiki/${record.node_token}`;
  }
  if (record.url) return record.url;
  const base = "https://www.feishu.cn";
  const byType: Record<string, string> = {
    folder: `${base}/drive/folder/${record.token}`,
    docx: `${base}/docx/${record.token}`,
    doc: `${base}/doc/${record.token}`,
    sheet: `${base}/sheets/${record.token}`,
    bitable: `${base}/base/${record.token}`,
    mindnote: `${base}/mindnote/${record.token}`,
    file: `${base}/file/${record.token}`,
  };
  return byType[record.type] ?? null;
}

/** @description 行对应的统计查询参数（GET /drive/v1/files/{file_token}/statistics）：
 *  wiki 节点实测结论：token 必须用 node_token + file_type=wiki
 *  （obj_token + wiki 会报 1069604 文档不存在；obj_token + docx 也可，
 *  但 sheet/bitable 需按真实类型区分，故统一走 node_token + wiki）；
 *  云盘行 token 用清单返回的 token，file_type 传 drive 的 type
 *  （docx 由后端探测回退 doc→docx，官方枚举未明确新版文档的归类）；
 *  不支持统计的类型返回 null */
function statsTargetOf(
  record: WikiNode | DriveItem,
): { token: string; fileType: string } | null {
  if ("node_token" in record) {
    return record.obj_type &&
      ["docx", "sheet", "bitable", "mindnote"].includes(record.obj_type)
      ? { token: record.node_token, fileType: "wiki" }
      : null;
  }
  return STATS_DRIVE_TYPES.includes(record.type)
    ? { token: record.token, fileType: record.type }
    : null;
}

/** @description 文件统计行（feishu_file_statistics 落库结果 / 飞书实时回源） */
type FileStatsRow = {
  file_token: string;
  file_type: string;
  uv: number | null;
  pv: number | null;
  like_count: number | null;
  uv_today: number | null;
  pv_today: number | null;
  like_count_today: number | null;
  stats_timestamp: number | null;
  fetched_at: string;
  from_cache?: boolean;
};

/** @description AI 总结结果（后端 summarize_doc 结构化输出） */
type SummaryResult = {
  title: string;
  overview: string;
  key_points: string[];
  action_items: string[];
};

const driveColumns: TableColumnsType<DriveItem> = [
  {
    title: "文件名",
    dataIndex: "name",
    render: (name: string, record) =>
      record.url ? (
        <Tooltip title="点击打开">
          <a
            href={record.url}
            target="_blank"
            rel="noreferrer"
            className="text-(--ant-color-primary)"
          >
            {name}
          </a>
        </Tooltip>
      ) : (
        // folder 等类型清单接口无 url：纯文本展示，避免渲染无效链接
        <span>{name}</span>
      ),
  },
  {
    title: "类型",
    dataIndex: "type",
    width: 100,
    render: (type: string) => <Tag>{DRIVE_TYPE_LABELS[type] ?? type}</Tag>,
  },
  {
    title: "修改时间",
    dataIndex: "modified_time",
    width: 170,
    render: (t: string) =>
      t ? dayjs(Number(t) * 1000).format("YYYY-MM-DD HH:mm") : "-",
  },
  {
    title: "数据",
    dataIndex: "_cached",
    width: 80,
    render: (_: unknown, record: DriveItem) =>
      record._cached ? (
        <Tag color="orange">缓存</Tag>
      ) : (
        <Tag color="green">实时</Tag>
      ),
  },
];

const wikiColumns: TableColumnsType<WikiNode> = [
  {
    title: "标题",
    dataIndex: "title",
    ellipsis: true,
    render: (title: string, record) => (
      // 飞书通用链接：打开后自动重定向到所在租户域名的文档页
      <a
        href={`https://www.feishu.cn/wiki/${record.node_token}`}
        target="_blank"
        rel="noreferrer"
        className="text-(--ant-color-primary)"
      >
        {title}
      </a>
    ),
  },
  {
    title: "类型",
    dataIndex: "obj_type",
    width: 100,
    render: (t: string | null) => (
      <Tag>{DRIVE_TYPE_LABELS[t ?? ""] ?? t ?? "-"}</Tag>
    ),
  },
  {
    title: "含子节点",
    dataIndex: "has_child",
    width: 90,
    render: (v: boolean) => (v ? <Tag color="blue">是</Tag> : <Tag>否</Tag>),
  },
  {
    title: "数据",
    dataIndex: "_cached",
    width: 80,
    render: (_: unknown, record: WikiNode) =>
      record._cached ? (
        <Tag color="orange">缓存</Tag>
      ) : (
        <Tag color="green">实时</Tag>
      ),
  },
];

function FeishuManagerContent() {
  // antd 全局 message 提示 API（由 App 上下文提供，用于错误/成功提示）
  const { message } = AntApp.useApp();
  // 用于 OAuth 回调后清掉 URL 上的 ?feishu_auth= 参数（router.replace）
  const router = useRouter();
  const searchParams = useSearchParams();
  // 飞书授权回调标志：?feishu_auth=ok|fail，据此提示授权结果并还原干净 URL
  const feishuAuth = searchParams.get("feishu_auth");

  // null = 状态查询中；false = 未授权；true = 已授权
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  // 「去授权」按钮 loading（跳转飞书授权页前阻止重复点击）
  const [authorizing, setAuthorizing] = useState(false);
  // 当前激活的 Tab：drive=云盘文档 / wiki=Wiki 文档 / chats=私聊监控
  const [activeTab, setActiveTab] = useState<"drive" | "wiki" | "chats">("drive");
  // 云盘文件列表（当前层级）；null = 尚未加载（首次进入 Tab 时自动拉取的触发条件）
  const [driveItems, setDriveItems] = useState<DriveItem[] | null>(null);
  // Wiki 节点列表（当前层级）；null = 尚未加载（含义同上）
  const [wikiItems, setWikiItems] = useState<WikiNode[] | null>(null);
  // 云盘层级路径栈：空 = 根目录；「查看文件夹」push，面包屑/返回 pop 到任意层，
  // 表格数据始终只渲染栈顶层级的直属内容（逐层进入替换，不做展开树）
  const [drivePath, setDrivePath] = useState<
    { token: string; name: string }[]
  >([]);
  // Wiki 层级路径栈：空 = 「我的文档库」顶层；spaceId 取自进入时的节点
  //（子节点接口按 space_id + parent_node_token 查询）
  const [wikiPath, setWikiPath] = useState<
    { nodeToken: string; title: string; spaceId: string }[]
  >([]);
  // 顶层列表加载中标志：驱动表格 loading 与「刷新」按钮 loading
  const [listLoading, setListLoading] = useState(false);

  // ===== AI 总结 / 定时任务（复用旧 feishu-docs 后端，doc_id 直传） =====
  // 总结模型（操作列「总结」与定时任务表单共用）
  const [summaryModel, setSummaryModel] = useState("gemini-3.1-flash-lite");
  // 正在总结的文档 doc_id（快照 + 总结两步合计的 loading 期间）
  const [summarizing, setSummarizing] = useState<string | null>(null);
  // AI 总结结果弹窗（null = 关闭）
  const [summary, setSummary] = useState<{
    docTitle: string;
    model: string;
    result: SummaryResult;
    elapsedSeconds: number | null;
  } | null>(null);
  // 定时任务列表（全部，wiki_url 存 wiki 节点 token，用于行匹配与筛选）
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  // 定时任务弹窗目标行（仅 wiki docx 行可设置；null = 关闭）
  const [scheduleTarget, setScheduleTarget] = useState<{
    nodeToken: string;
    title: string;
  } | null>(null);

  // ===== 表格上方筛选表单 =====
  // 关键词：按名称/标题、链接、token 模糊匹配
  const [keyword, setKeyword] = useState("");
  // 定时任务筛选：all=全部 / yes=有任务 / no=无任务（仅 Wiki tab 有意义）
  const [scheduleFilter, setScheduleFilter] = useState<"all" | "yes" | "no">(
    "all",
  );

  // 文件统计弹窗：null = 关闭；statsTarget 指当前查询的文件，statsRow 为落库结果
  const [statsTarget, setStatsTarget] = useState<{
    token: string;
    fileType: string;
    label: string;
  } | null>(null);
  const [statsRow, setStatsRow] = useState<FileStatsRow | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  /** @description 带 429 自动重试的 fetch：入口限流 1次/8秒，遇 429 等 8.5 秒
   *   后重试（最多 2 次）；等待期间调用方保持加载态，一次交互等到数据 */
  const fetchJsonWithRetry = useCallback(
    async (url: string, failLabel: string) => {
      for (let attempt = 0; ; attempt++) {
        const res = await fetch(url);
        const data = await res.json().catch(() => ({}));
        if (res.ok) return data;
        if (res.status === 429 && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 8500));
          continue;
        }
        throw new Error(data?.error ?? data?.detail ?? failLabel);
      }
    },
    [],
  );

  /** @description 查询当前用户是否已授权飞书 */
  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/feishu-manager?type=auth-status");
      const data = await res.json();
      setAuthorized(res.ok && data.authorized === true);
    } catch {
      setAuthorized(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (feishuAuth === "ok") message.success("飞书授权成功");
      if (feishuAuth === "fail") message.error("飞书授权失败或已超时，请重试");
      if (feishuAuth) router.replace("/admin/feishu-manager");
      await loadStatus();
    })();
  }, [feishuAuth, loadStatus, message, router]);

  /** @description 去授权：oauth-start 拿授权链接后整页跳转飞书授权页 */
  const startAuth = useCallback(async () => {
    setAuthorizing(true);
    try {
      const res = await fetch("/api/admin/feishu-manager?type=oauth-start");
      const data = await res.json();
      if (!res.ok || !data.authorize_url)
        throw new Error(data?.error ?? "生成授权链接失败");
      window.location.href = data.authorize_url as string;
    } catch (err) {
      message.error(err instanceof Error ? err.message : "发起授权失败");
      setAuthorizing(false);
    }
  }, [message]);

  /** @description 拉取云盘当前层级列表：路径栈为空 = 根目录（owner 过滤），
   *  否则 = 栈顶文件夹的直属子文件（同一接口体系，均带后端 2 分钟缓存）；
   *  force=true 跳过缓存强制回源；path 参数供导航时传入新栈（默认当前栈） */
  const loadDrive = useCallback(
    async (force = false, path: typeof drivePath = drivePath) => {
      const parent = path[path.length - 1];
      const query = force ? "&refresh=true" : "";
      const url = parent
        ? `/api/admin/feishu-manager?type=drive-children&folderToken=${encodeURIComponent(parent.token)}${query}`
        : `/api/admin/feishu-manager?type=drive${query}`;
      setListLoading(true);
      try {
        const data = await fetchJsonWithRetry(url, "拉取列表失败");
        setDriveItems(
          Array.isArray(data.items)
            ? (data.items as DriveItem[]).map((it) => ({
                ...it,
                _cached: data.cached === true,
              }))
            : [],
        );
      } catch (err) {
        message.error(err instanceof Error ? err.message : "拉取列表失败");
        setDriveItems([]);
      } finally {
        setListLoading(false);
      }
    },
    [drivePath, message, fetchJsonWithRetry],
  );

  /** @description 拉取 Wiki 当前层级节点列表：路径栈为空 = 「我的文档库」顶层，
   *  否则 = 栈顶节点的直属一级子节点（节点接口 + parent_node_token）；
   *  force=true 跳过缓存；path 参数供导航时传入新栈（默认当前栈） */
  const loadWiki = useCallback(
    async (force = false, path: typeof wikiPath = wikiPath) => {
      const top = path[path.length - 1];
      const query = force ? "&refresh=true" : "";
      const url = top
        ? `/api/admin/feishu-manager?type=wiki-nodes&spaceId=${encodeURIComponent(top.spaceId)}` +
          `&parentNodeToken=${encodeURIComponent(top.nodeToken)}${query}`
        : `/api/admin/feishu-manager?type=wiki${query}`;
      setListLoading(true);
      try {
        const data = await fetchJsonWithRetry(url, "拉取列表失败");
        setWikiItems(
          Array.isArray(data.items)
            ? (data.items as WikiNode[]).map((it) => ({
                ...it,
                _cached: data.cached === true,
              }))
            : [],
        );
      } catch (err) {
        message.error(err instanceof Error ? err.message : "拉取列表失败");
        setWikiItems([]);
      } finally {
        setListLoading(false);
      }
    },
    [wikiPath, message, fetchJsonWithRetry],
  );

  /** @description 云盘导航：进入子文件夹（压栈并加载该层），表格替换为直属子文件 */
  const enterDriveFolder = useCallback(
    (record: DriveItem) => {
      const next = [...drivePath, { token: record.token, name: record.name }];
      setDrivePath(next);
      void loadDrive(false, next);
    },
    [drivePath, loadDrive],
  );

  /** @description 云盘导航：跳到任意层（level=-1 = 根目录；「返回上一层」= 栈长-2） */
  const gotoDriveLevel = useCallback(
    (level: number) => {
      const next = drivePath.slice(0, level + 1);
      setDrivePath(next);
      void loadDrive(false, next);
    },
    [drivePath, loadDrive],
  );

  /** @description Wiki 导航：进入有子节点的节点（压栈并加载直属子节点） */
  const enterWikiNode = useCallback(
    (record: WikiNode) => {
      const next = [
        ...wikiPath,
        {
          nodeToken: record.node_token,
          title: record.title,
          spaceId: record.space_id,
        },
      ];
      setWikiPath(next);
      void loadWiki(false, next);
    },
    [wikiPath, loadWiki],
  );

  /** @description Wiki 导航：跳到任意层（level=-1 = 「我的文档库」顶层） */
  const gotoWikiLevel = useCallback(
    (level: number) => {
      const next = wikiPath.slice(0, level + 1);
      setWikiPath(next);
      void loadWiki(false, next);
    },
    [wikiPath, loadWiki],
  );

  /** @description 分享按钮：复制源文档链接到剪贴板；
   *  clipboard API 仅在安全上下文（https/localhost）可用，http 环境退回
   *  临时 textarea + execCommand 方案 */
  const copySourceLink = useCallback(
    (record: WikiNode | DriveItem) => {
      const link = sourceLinkOf(record);
      if (!link) {
        message.warning("该行没有可分享的链接");
        return;
      }
      const fallbackCopy = () => {
        const ta = document.createElement("textarea");
        ta.value = link;
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand("copy");
          message.success("链接已复制");
        } catch {
          message.error("复制失败，请手动复制");
        } finally {
          document.body.removeChild(ta);
        }
      };
      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(link)
          .then(() => message.success("链接已复制"))
          .catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    },
    [message],
  );

  /** @description 云盘面包屑：根目录可点击回根，中间层可点击跳转，末级为纯文本 */
  const driveBreadcrumb = (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <Breadcrumb
        items={[
          {
            title: (
              <a onClick={() => gotoDriveLevel(-1)}>
                {drivePath.length ? "根目录" : "云盘文档"}
              </a>
            ),
          },
          ...drivePath.map((p, i) => ({
            title:
              i < drivePath.length - 1 ? (
                <a onClick={() => gotoDriveLevel(i)}>{p.name}</a>
              ) : (
                <span className="text-(--ant-color-text)">{p.name}</span>
              ),
          })),
        ]}
      />
      <Button
        size="small"
        icon={<ArrowUpOutlined />}
        disabled={!drivePath.length}
        onClick={() => gotoDriveLevel(drivePath.length - 2)}
      >
        返回上一层
      </Button>
    </div>
  );

  /** @description Wiki 面包屑：顶层为「我的文档库」，其余同云盘 */
  const wikiBreadcrumb = (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <Breadcrumb
        items={[
          {
            title: (
              <a onClick={() => gotoWikiLevel(-1)}>
                {wikiPath.length ? "我的文档库" : "Wiki 文档"}
              </a>
            ),
          },
          ...wikiPath.map((p, i) => ({
            title:
              i < wikiPath.length - 1 ? (
                <a onClick={() => gotoWikiLevel(i)}>{p.title}</a>
              ) : (
                <span className="text-(--ant-color-text)">{p.title}</span>
              ),
          })),
        ]}
      />
      <Button
        size="small"
        icon={<ArrowUpOutlined />}
        disabled={!wikiPath.length}
        onClick={() => gotoWikiLevel(wikiPath.length - 2)}
      >
        返回上一层
      </Button>
    </div>
  );

  useEffect(() => {
    (async () => {
      if (!authorized) return;
      if (activeTab === "drive" && driveItems === null) await loadDrive();
      if (activeTab === "wiki" && wikiItems === null) await loadWiki();
    })();
  }, [authorized, activeTab, driveItems, wikiItems, loadDrive, loadWiki]);

  // ===== AI 总结 / 定时任务处理 =====

  /** @description 拉取当前用户全部定时总结任务（行匹配与「有/无任务」筛选共用） */
  const loadSchedules = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/feishu-docs?schedules=1");
      const data = await res.json();
      setSchedules(
        res.ok && Array.isArray(data.schedules)
          ? (data.schedules as ScheduleItem[])
          : [],
      );
    } catch {
      setSchedules([]);
    }
  }, []);

  // 已授权后拉取定时任务列表
  useEffect(() => {
    if (authorized) void loadSchedules();
  }, [authorized, loadSchedules]);

  /** @description 某行对应的可总结文档 doc_id：wiki 取 docx 的 obj_token；drive 取 docx 的 token；其余类型不可总结 */
  const rowDocId = useCallback(
    (record: WikiNode | DriveItem): string | null => {
      if ("node_token" in record)
        return record.obj_type === "docx" && record.obj_token
          ? record.obj_token
          : null;
      return record.type === "docx" ? record.token : null;
    },
    [],
  );

  /** @description 行级手动总结：先确保 PDF 快照（revision 未变自动跳过），再触发 AI 总结（耗时 10~60 秒） */
  const runRowSummary = useCallback(
    async (record: WikiNode | DriveItem, docId: string, title: string) => {
      setSummarizing(docId);
      try {
        const snapRes = await fetch("/api/admin/feishu-docs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "snapshot", doc_id: docId }),
        });
        const snapData = await snapRes.json();
        if (!snapRes.ok)
          throw new Error(
            snapData?.error ?? snapData?.detail ?? "更新快照失败",
          );
        const snap = (
          snapData.results as
            | Array<{ ok?: boolean; error?: string }>
            | undefined
        )?.[0];
        if (!snap?.ok) throw new Error(snap?.error ?? "更新快照失败");

        const res = await fetch("/api/admin/feishu-docs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "summary",
            doc_id: docId,
            model: summaryModel,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "AI 总结失败");
        const result = data.summary as SummaryResult | undefined;
        if (!result) throw new Error("总结结果为空");
        setSummary({
          docTitle: result.title ?? title,
          model: (data.model as string) ?? "",
          result,
          elapsedSeconds: (data.elapsed_seconds as number | null) ?? null,
        });
        message.success(
          `AI 总结完成，耗时 ${(data.elapsed_seconds as number) ?? "?"} 秒`,
        );
      } catch (err) {
        message.error(err instanceof Error ? err.message : "AI 总结失败");
      } finally {
        setSummarizing(null);
      }
    },
    [message, summaryModel],
  );

  /** @description 打开某 wiki docx 行的定时任务弹窗（查询与表单逻辑在 ScheduleModal 内） */
  const openSchedule = useCallback((record: WikiNode) => {
    setScheduleTarget({ nodeToken: record.node_token, title: record.title });
  }, []);

  /** @description 查询单个文件流量统计（后端调 drive statistics 接口并落库，
   *  5 分钟内重复点击直接读库不触达飞书；refresh=true 强制回源） */
  const openStats = useCallback(
    async (
      target: { token: string; fileType: string; label: string },
      refresh = false,
    ) => {
      setStatsTarget(target);
      setStatsLoading(true);
      try {
        const q = new URLSearchParams({
          type: "file-statistics",
          fileToken: target.token,
          fileType: target.fileType,
        });
        if (refresh) q.set("refresh", "true");
        const res = await fetch(`/api/admin/feishu-manager?${q.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? data?.detail ?? "统计查询失败");
        setStatsRow(data as FileStatsRow);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "统计查询失败");
        setStatsTarget(null);
      } finally {
        setStatsLoading(false);
      }
    },
    [message],
  );

  // 有定时任务的 wiki 节点 token 集合（行匹配与筛选共用）
  const scheduledNodeTokens = useMemo(
    () => new Set(schedules.map((s) => s.wiki_url)),
    [schedules],
  );

  // 筛选后的 Wiki 顶层行：关键词匹配标题/token + 有无定时任务
  const filteredWiki = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (wikiItems ?? []).filter((r) => {
      if (
        kw &&
        ![r.title, r.node_token, r.obj_token ?? ""].some((v) =>
          v.toLowerCase().includes(kw),
        )
      )
        return false;
      if (scheduleFilter === "yes" && !scheduledNodeTokens.has(r.node_token))
        return false;
      if (scheduleFilter === "no" && scheduledNodeTokens.has(r.node_token))
        return false;
      return true;
    });
  }, [wikiItems, keyword, scheduleFilter, scheduledNodeTokens]);

  // 筛选后的云盘顶层行：关键词匹配文件名/链接/token（定时任务仅支持 wiki，云盘不参与该筛选）
  const filteredDrive = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (driveItems ?? []).filter((r) =>
      kw
        ? [r.name, r.url ?? "", r.token].some((v) =>
            v.toLowerCase().includes(kw),
          )
        : true,
    );
  }, [driveItems, keyword]);

  // ===== 操作列 / 定时列（依赖组件状态，组件内构建） =====

  /** @description 打开快照预览页（/admin/feishu-manager/doc-daily：PDF 预览 + 定时任务 + 每日摘要）；
   *  wiki 行附带 wiki_url（节点 token）作为上下文，云盘行不传 */
  const openDocDaily = useCallback(
    (record: WikiNode | DriveItem) => {
      const docId = rowDocId(record);
      if (!docId) {
        message.warning("该行没有文档 ID，无法查看");
        return;
      }
      const params = new URLSearchParams({
        doc_id: docId,
        title: "node_token" in record ? record.title : record.name,
      });
      if ("node_token" in record) params.set("wiki_url", record.node_token);
      window.open(`/admin/feishu-manager/doc-daily?${params.toString()}`, "_blank");
    },
    [rowDocId],
  );

  /** @description wiki 操作列：有子节点的行可进入；docx 行可统计 + 可总结 + 可设置定时 */
  const wikiActionColumn: TableColumnsType<WikiNode>[number] = {
    title: "操作",
    key: "action",
    render: (_, record) => {
      const docId = rowDocId(record);
      const stats = statsTargetOf(record);
      const shareable = sourceLinkOf(record) !== null;
      // 无子节点、非可总结、不支持统计且无链接可分享的类型不渲染按钮
      if (!record.has_child && !docId && !stats && !shareable) return null;
      return (
        <Space size={4}>
          {record.has_child && (
            <Tooltip title="查看该节点的直属子节点（替换当前表格内容）">
              <Button
                size="small"
                icon={<FolderOpenOutlined />}
                onClick={() => enterWikiNode(record)}
              >
                进入
              </Button>
            </Tooltip>
          )}
          {stats && (
            <Tooltip title="查看该文档的阅读 / 点赞统计（结果落库，5 分钟内复用）">
              <Button
                size="small"
                icon={<BarChartOutlined />}
                onClick={() =>
                  void openStats({ ...stats, label: record.title })
                }
              >
                统计
              </Button>
            </Tooltip>
          )}
          {shareable && (
            <Tooltip title="复制源文档链接到剪贴板">
              <Button
                size="small"
                icon={<ShareAltOutlined />}
                onClick={() => copySourceLink(record)}
              >
                分享
              </Button>
            </Tooltip>
          )}
          {docId && (
            <>
          <Tooltip title="新开标签页查看该文档的快照预览（PDF / 定时任务 / 每日摘要）">
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => openDocDaily(record)}
            >
              查看
            </Button>
          </Tooltip>
          <Tooltip title="先更新快照再 AI 总结（耗时 10~60 秒）">
            <Button
              size="small"
              icon={<RobotOutlined />}
              disabled={summarizing !== null && summarizing !== docId}
              loading={summarizing === docId}
              onClick={() => void runRowSummary(record, docId, record.title)}
            >
              总结
            </Button>
          </Tooltip>
          <Tooltip title="为该文档设置定时总结任务">
            <Button
              size="small"
              icon={<ClockCircleOutlined />}
              onClick={() => openSchedule(record)}
            >
              定时
            </Button>
          </Tooltip>
            </>
          )}
        </Space>
      );
    },
  };

  /** @description wiki 定时任务标记列：与「有/无定时任务」筛选呼应 */
  const wikiScheduleColumn: TableColumnsType<WikiNode>[number] = {
    title: "定时任务",
    key: "schedule",
    width: 90,
    render: (_, record) =>
      scheduledNodeTokens.has(record.node_token) ? (
        <Tag color="blue">有</Tag>
      ) : (
        <Tag>无</Tag>
      ),
  };

  /** @description drive 操作列：文件夹行可进入；docx 可总结；docx/表格/多维表格等支持统计 */
  const driveActionColumn: TableColumnsType<DriveItem>[number] = {
    title: "操作",
    key: "action",
    render: (_, record) => {
      if (record.type === "folder") {
        return (
          <Space size={4}>
            <Tooltip title="查看该文件夹下的本人文件（替换当前表格内容）">
              <Button
                size="small"
                icon={<FolderOpenOutlined />}
                onClick={() => enterDriveFolder(record)}
              >
                查看文件夹
              </Button>
            </Tooltip>
            <Tooltip title="复制文件夹链接到剪贴板">
              <Button
                size="small"
                icon={<ShareAltOutlined />}
                onClick={() => copySourceLink(record)}
              >
                分享
              </Button>
            </Tooltip>
          </Space>
        );
      }
      const docId = rowDocId(record);
      const stats = statsTargetOf(record);
      const shareable = sourceLinkOf(record) !== null;
      // 非可总结、不支持统计且无链接可分享的类型不渲染按钮
      if (!docId && !stats && !shareable) return null;
      return (
        <Space size={4}>
          {stats && (
            <Tooltip title="查看该文件的阅读 / 点赞统计（结果落库，5 分钟内复用）">
              <Button
                size="small"
                icon={<BarChartOutlined />}
                onClick={() =>
                  void openStats({ ...stats, label: record.name })
                }
              >
                统计
              </Button>
            </Tooltip>
          )}
          {shareable && (
            <Tooltip title="复制源文档链接到剪贴板">
              <Button
                size="small"
                icon={<ShareAltOutlined />}
                onClick={() => copySourceLink(record)}
              >
                分享
              </Button>
            </Tooltip>
          )}
          {docId && (
            <>
          <Tooltip title="新开标签页查看该文档的快照预览（PDF / 定时任务 / 每日摘要）">
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => openDocDaily(record)}
            >
              查看
            </Button>
          </Tooltip>
          <Tooltip title="先更新快照再 AI 总结（耗时 10~60 秒）">
            <Button
              size="small"
              icon={<RobotOutlined />}
              disabled={summarizing !== null && summarizing !== docId}
              loading={summarizing === docId}
              onClick={() => void runRowSummary(record, docId, record.name)}
            >
              总结
            </Button>
          </Tooltip>
          <Tooltip title="定时任务调度基于知识库节点，云盘文档暂不支持">
            <Button size="small" icon={<ClockCircleOutlined />} disabled>
              定时
            </Button>
          </Tooltip>
            </>
          )}
        </Space>
      );
    },
  };

  const wikiColumnsWithAction: TableColumnsType<WikiNode> = [
    ...wikiColumns,
    wikiScheduleColumn,
    wikiActionColumn,
  ];
  const driveColumnsWithAction: TableColumnsType<DriveItem> = [
    ...driveColumns,
    driveActionColumn,
  ];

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
          subTitle="授权后可查看你飞书账号的云盘文档与 Wiki 文档库列表（仅只读权限）"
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
      {/* 表格上方筛选表单：关键词（名称/链接/token）+ 有无定时任务 + 总结模型（私聊监控 Tab 用不到，隐藏） */}
      {activeTab !== "chats" && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
        <Input
          allowClear
          prefix={
            <SearchOutlined className="text-(--ant-color-text-quaternary)" />
          }
          placeholder="按名称 / 链接 / token 筛选"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 280 }}
        />
        {activeTab === "wiki" && (
          <Select
            value={scheduleFilter}
            onChange={(v) => setScheduleFilter(v)}
            style={{ width: 150 }}
            options={[
              { value: "all", label: "全部任务" },
              { value: "yes", label: "有定时任务" },
              { value: "no", label: "无定时任务" },
            ]}
          />
        )}
        <span className="text-xs text-(--ant-color-text-tertiary)">
          总结模型
        </span>
        <Select
          value={summaryModel}
          onChange={(v) => setSummaryModel(v)}
          style={{ width: 240 }}
          options={MODEL_OPTIONS.map((o) => ({
            value: o.value,
            label: o.label,
            title: o.desc,
          }))}
        />
      </div>
      )}
      <Tabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as "drive" | "wiki" | "chats")}
        items={[
          {
            key: "drive",
            label: (
              <span>
                <CloudOutlined /> 云盘文档
              </span>
            ),
            children: (
              <div>
                {driveBreadcrumb}
                <Table<DriveItem>
                  rowKey={(r) => r.token}
                  columns={driveColumnsWithAction}
                  dataSource={filteredDrive}
                  loading={listLoading && activeTab === "drive"}
                  pagination={{ hideOnSinglePage: true, showSizeChanger: false }}
                  locale={{
                    emptyText: (
                      <Empty
                        description={
                          drivePath.length
                            ? "该文件夹下没有文件"
                            : "云盘根目录下没有你的文档"
                        }
                      />
                    ),
                  }}
                />
              </div>
            ),
          },
          {
            key: "wiki",
            label: (
              <span>
                <CloudServerOutlined /> Wiki 文档
              </span>
            ),
            children: (
              <div>
                {wikiBreadcrumb}
                <Table<WikiNode>
                  rowKey={(r) => r.node_token}
                  columns={wikiColumnsWithAction}
                  dataSource={filteredWiki}
                  loading={listLoading && activeTab === "wiki"}
                  pagination={{ hideOnSinglePage: true, showSizeChanger: false }}
                  locale={{
                    emptyText: (
                      <Empty
                        description={
                          wikiPath.length
                            ? "该节点下没有子节点"
                            : "我的文档库下没有顶层节点"
                        }
                      />
                    ),
                  }}
                />
              </div>
            ),
          },
          {
            key: "chats",
            label: (
              <span>
                <MessageOutlined /> 私聊监控
              </span>
            ),
            children: <ChatMonitorPanel />,
          },
        ]}
        tabBarExtraContent={
          <Space size={4}>
            {/* 已授权状态下也提供入口：scope 变更（如新增 IM 权限）后需重新走
                OAuth 签发新 token，刷新（refresh）不会更新权限清单 */}
            <Button
              size="small"
              icon={<CloudOutlined />}
              onClick={() => void startAuth()}
            >
              重新授权
            </Button>
            {activeTab !== "chats" && (
              <Button
                size="small"
                icon={<ReloadOutlined />}
                loading={listLoading}
                onClick={() => {
                  // 强制回源当前层级（面包屑所在层），跳过后端 2 分钟缓存
                  if (activeTab === "drive") void loadDrive(true);
                  else void loadWiki(true);
                }}
              >
                刷新
              </Button>
            )}
          </Space>
        }
      />
      <Typography.Text type="secondary" className="mt-2 block text-xs">
        数据以登录用户身份实时从飞书拉取；授权凭证已按用户落库，到期自动续期。
      </Typography.Text>

      {/* 文件统计弹窗（uv/pv/点赞，落库 5 分钟内复用，刷新强制回源） */}
      <Modal
        open={statsTarget !== null}
        title={
          <span className="break-all">
            <BarChartOutlined /> 流量统计：{statsTarget?.label}
          </span>
        }
        footer={
          <Space>
            <Tooltip title="拉取最新统计数据（跳过 5 分钟缓存）">
              <Button
                icon={<ReloadOutlined />}
                loading={statsLoading}
                onClick={() =>
                  statsTarget && void openStats(statsTarget, true)
                }
              >
                刷新
              </Button>
            </Tooltip>
            <Button onClick={() => setStatsTarget(null)}>关闭</Button>
          </Space>
        }
        width={520}
        onCancel={() => setStatsTarget(null)}
      >
        <Spin spinning={statsLoading}>
          <Row gutter={16}>
            <Col span={8}>
              <Statistic title="阅读人数 (UV)" value={statsRow?.uv ?? "-"} />
            </Col>
            <Col span={8}>
              <Statistic title="阅读次数 (PV)" value={statsRow?.pv ?? "-"} />
            </Col>
            <Col span={8}>
              <Statistic title="点赞" value={statsRow?.like_count ?? "-"} />
            </Col>
          </Row>
          <div className="mt-4 flex flex-col gap-1 text-xs text-(--ant-color-text-tertiary)">
            <span>
              今日增量：UV {statsRow?.uv_today ?? "-"} · PV{" "}
              {statsRow?.pv_today ?? "-"} · 点赞{" "}
              {statsRow?.like_count_today ?? "-"}
            </span>
            <span>
              飞书统计更新时间：
              {statsRow?.stats_timestamp
                ? dayjs(Number(statsRow.stats_timestamp) * 1000).format(
                    "YYYY-MM-DD HH:mm:ss",
                  )
                : "-"}
            </span>
            <span>
              数据拉取时间：
              {statsRow?.fetched_at
                ? dayjs(statsRow.fetched_at).format("YYYY-MM-DD HH:mm:ss")
                : "-"}
              {statsRow?.from_cache
                ? "（5 分钟内缓存数据，点「刷新」拉取最新统计）"
                : ""}
            </span>
            <span>
              file_type：{statsRow?.file_type ?? "-"} · token：
              {statsRow?.file_token ?? "-"}
            </span>
          </div>
        </Spin>
      </Modal>

      {/* AI 总结结果弹窗 */}
      <Modal
        open={summary !== null}
        title={
          <span>
            AI 总结：{summary?.docTitle}
            {summary?.model && (
              <span className="ml-2 text-xs font-normal text-(--ant-color-text-tertiary)">
                {summary.model}
              </span>
            )}
            {summary?.elapsedSeconds != null && (
              <span className="ml-2 text-xs font-normal text-(--ant-color-text-tertiary)">
                耗时 {summary.elapsedSeconds} 秒
              </span>
            )}
          </span>
        }
        footer={null}
        width={760}
        onCancel={() => setSummary(null)}
      >
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-auto">
          <div>
            <Typography.Title level={5} className="mb-1">
              概述
            </Typography.Title>
            <p className="text-sm leading-6 text-(--ant-color-text)">
              {summary?.result.overview}
            </p>
          </div>
          <div>
            <Typography.Title level={5} className="mb-1">
              内容要点
            </Typography.Title>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-6 text-(--ant-color-text)">
              {summary?.result.key_points.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
          {summary?.result.action_items.length ? (
            <div>
              <Typography.Title level={5} className="mb-1">
                待办 / 行动项
              </Typography.Title>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-6 text-(--ant-color-warning)">
                {summary?.result.action_items.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <Empty
              description="无待办事项"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          )}
        </div>
      </Modal>

      {/* 行级定时总结任务弹窗（组件内自带右侧任务查询/启停/删除，见 ScheduleModal.tsx） */}
      <ScheduleModal
        target={scheduleTarget}
        summaryModel={summaryModel}
        onSaved={() => void loadSchedules()}
        onClose={() => {
          // 关闭弹窗时强制刷新任务列表（表格「定时任务」列与顶部筛选保持最新）
          setScheduleTarget(null);
          void loadSchedules();
        }}
      />
    </PageLayout>
  );
}

export default function AdminFeishuManagerPage() {
  return (
    <Suspense fallback={null}>
      <FeishuManagerContent />
    </Suspense>
  );
}
