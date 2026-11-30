"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  App as AntApp,
  Button,
  Empty,
  Result,
  Spin,
  Tabs,
  Tag,
  Typography,
  type TableColumnsType,
} from "antd";
import {
  CloudOutlined,
  CloudServerOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import PageLayout from "@/components/PageLayout";
import LazyExpandableTable from "@/components/LazyExpandableTable";

/**
 * @description 飞书管理：以登录用户身份（user_access_token）查看飞书数据。
 *   Tabs 切换「云盘文档」与「Wiki 文档」两个列表；未授权时展示「去授权」，
 *   授权走 oauth-start 生成链接 → 飞书授权 → 回调路由换 token 落库 → 跳回本页
 */

/** @description 云盘文件（/api/feishu-manager/drive/list，owner 过滤为本人） */
type DriveItem = {
  name: string;
  type: string;
  token: string;
  url: string;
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
};

const driveColumns: TableColumnsType<DriveItem> = [
  {
    title: "文件名",
    dataIndex: "name",
    render: (name: string, record) => (
      <a
        href={record.url}
        target="_blank"
        rel="noreferrer"
        className="text-(--ant-color-primary)"
      >
        {name}
      </a>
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
  { title: "标题", dataIndex: "title", ellipsis: true },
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
  // 当前激活的 Tab：drive=云盘文档 / wiki=Wiki 文档
  const [activeTab, setActiveTab] = useState<"drive" | "wiki">("drive");
  // 云盘文件列表；null = 尚未加载（作为首次进入当前 Tab 时自动拉取的触发条件）
  const [driveItems, setDriveItems] = useState<DriveItem[] | null>(null);
  // Wiki「我的文档库」顶层节点列表；null = 尚未加载（含义同上）
  const [wikiItems, setWikiItems] = useState<WikiNode[] | null>(null);
  // 表格代数：点「刷新」时 +1 作为 key 重挂载表格，清空组件内部已懒加载的子行
  const [tableEpoch, setTableEpoch] = useState(0);
  // 顶层列表加载中标志：驱动表格 loading 与「刷新」按钮 loading
  const [listLoading, setListLoading] = useState(false);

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

  /** @description 拉取云盘文件列表（force=true 跳过后端 2 分钟缓存强制回源） */
  const loadDrive = useCallback(
    async (force = false) => {
      setListLoading(true);
      try {
        const data = await fetchJsonWithRetry(
          `/api/admin/feishu-manager?type=drive${force ? "&refresh=true" : ""}`,
          "拉取列表失败",
        );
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
    [message, fetchJsonWithRetry],
  );

  /** @description 拉取 Wiki「我的文档库」顶层节点列表（后端只走节点接口；force=true 跳过缓存） */
  const loadWiki = useCallback(
    async (force = false) => {
      setListLoading(true);
      try {
        const data = await fetchJsonWithRetry(
          `/api/admin/feishu-manager?type=wiki${force ? "&refresh=true" : ""}`,
          "拉取列表失败",
        );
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
    [message, fetchJsonWithRetry],
  );

  /** @description wiki 触发行为：拉某节点直属一级子节点（失败抛错，组件负责失败态） */
  const loadWikiChildren = useCallback(
    async (record: WikiNode): Promise<WikiNode[]> => {
      try {
        const data = await fetchJsonWithRetry(
          `/api/admin/feishu-manager?type=wiki-nodes&spaceId=${encodeURIComponent(record.space_id)}` +
            `&parentNodeToken=${encodeURIComponent(record.node_token)}`,
          "拉取子节点失败",
        );
        return Array.isArray(data.items)
          ? (data.items as WikiNode[]).map((it) => ({
              ...it,
              _cached: data.cached === true,
            }))
          : [];
      } catch (err) {
        message.error(err instanceof Error ? err.message : "拉取子节点失败");
        throw err;
      }
    },
    [message, fetchJsonWithRetry],
  );

  /** @description drive 触发行为：拉文件夹下的本人文件（失败抛错，组件负责失败态） */
  const loadDriveChildren = useCallback(
    async (record: DriveItem): Promise<DriveItem[]> => {
      try {
        const data = await fetchJsonWithRetry(
          `/api/admin/feishu-manager?type=drive-children&folderToken=${encodeURIComponent(record.token)}`,
          "拉取子文件失败",
        );
        return Array.isArray(data.items)
          ? (data.items as DriveItem[]).map((it) => ({
              ...it,
              _cached: data.cached === true,
            }))
          : [];
      } catch (err) {
        message.error(err instanceof Error ? err.message : "拉取子文件失败");
        throw err;
      }
    },
    [message, fetchJsonWithRetry],
  );

  useEffect(() => {
    (async () => {
      if (!authorized) return;
      if (activeTab === "drive" && driveItems === null) await loadDrive();
      if (activeTab === "wiki" && wikiItems === null) await loadWiki();
    })();
  }, [authorized, activeTab, driveItems, wikiItems, loadDrive, loadWiki]);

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
      <Tabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as "drive" | "wiki")}
        items={[
          {
            key: "drive",
            label: (
              <span>
                <CloudOutlined /> 云盘文档
              </span>
            ),
            children: (
              <LazyExpandableTable<DriveItem>
                key={`drive-${tableEpoch}`}
                rowKey={(r) => r.token}
                columns={driveColumns}
                rows={driveItems ?? []}
                isExpandable={(r) => r.type === "folder"}
                loadChildren={loadDriveChildren}
                loading={listLoading && activeTab === "drive"}
                pagination={{ hideOnSinglePage: true, showSizeChanger: false }}
                emptyText={<Empty description="云盘根目录下没有你的文档" />}
              />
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
              <LazyExpandableTable<WikiNode>
                key={`wiki-${tableEpoch}`}
                rowKey={(r) => r.node_token}
                columns={wikiColumns}
                rows={wikiItems ?? []}
                isExpandable={(r) => r.has_child}
                loadChildren={loadWikiChildren}
                loading={listLoading && activeTab === "wiki"}
                pagination={{ hideOnSinglePage: true, showSizeChanger: false }}
                emptyText={<Empty description="我的文档库下没有顶层节点" />}
              />
            ),
          },
        ]}
        tabBarExtraContent={
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={listLoading}
            onClick={() => {
              // 换 key 重挂载表格，清空组件内部已懒加载的子行，再强制回源顶层
              setTableEpoch((e) => e + 1);
              if (activeTab === "drive") void loadDrive(true);
              else void loadWiki(true);
            }}
          >
            刷新
          </Button>
        }
      />
      <Typography.Text type="secondary" className="mt-2 block text-xs">
        数据以登录用户身份实时从飞书拉取；授权凭证已按用户落库，到期自动续期。
      </Typography.Text>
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
