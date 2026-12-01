"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  App as AntApp,
  Button,
  Empty,
  Modal,
  Spin,
  Tag,
  Typography,
} from "antd";
import {
  ClockCircleOutlined,
  EyeOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import PageLayout from "@/components/PageLayout";
import ScheduleList, { type ScheduleItem } from "@/components/feishu/ScheduleList";

/**
 * @description 文档日报页（路由 /admin/feishu-manager/doc-daily，从文档管理页
 *   「查看」新标签页进入）：左右布局，左侧上下布局——上方预览该文档最近一次
 *   快照 PDF，下方展示该文档的定时总结任务设置情况（启停 / 删除）；右侧为该
 *   文档的每日摘要记录列表，点击「查看」弹窗展示结构化总结（概述 / 内容要点 / 待办）
 */

/** @description 快照简要信息（GET ?doc_id= 返回的 current） */
type SnapshotBrief = {
  record_id: string;
  title: string | null;
  revision: number | null;
  pdf_url: string | null;
  started_at: string | null;
};

/** @description 结构化总结结果（report_summaries.summary JSON 字段） */
type SummaryResult = {
  title: string;
  overview: string;
  key_points: string[];
  action_items: string[];
};

/** @description 每日摘要记录（report_summaries 表行，最新在前） */
type SummaryRecord = {
  id: string;
  doc_id: string;
  model: string | null;
  summary: SummaryResult | null;
  elapsed_ms: number | null;
  created_at: string;
};

/** @description ISO 时间转本地时区显示（库内为 UTC，落库用 Supabase now() 默认值） */
const fmtLocal = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** @description 快照时间 / revision 标注（预览区上方展示） */
const snapshotLabel = (s: SnapshotBrief) => {
  const time = s.started_at ? fmtLocal(s.started_at) : "";
  return `revision ${s.revision ?? "—"} · ${time}`;
};

/** @description 日报页主体：searchParams 读取 doc_id / title / wiki_url */
function DocDailyContent() {
  const { message } = AntApp.useApp();
  const searchParams = useSearchParams();
  const docId = searchParams.get("doc_id") ?? "";
  const title = searchParams.get("title") ?? "";
  const wikiUrl = searchParams.get("wiki_url") ?? "";

  // 最近一次 PDF 快照（null = 无快照）
  const [snapshot, setSnapshot] = useState<SnapshotBrief | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  // 该文档的定时总结任务列表
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  // 每日摘要记录列表
  const [summaries, setSummaries] = useState<SummaryRecord[]>([]);
  const [summariesLoading, setSummariesLoading] = useState(true);
  // 当前查看的摘要记录（null = 弹窗关闭）
  const [activeSummary, setActiveSummary] = useState<SummaryRecord | null>(
    null,
  );

  /** @description 挂载：并行拉取最近快照与摘要记录（均按 doc_id 查询） */
  useEffect(() => {
    (async () => {
      if (!docId) {
        setSnapshotLoading(false);
        setSummariesLoading(false);
        return;
      }
      try {
        const res = await fetch(
          `/api/admin/feishu-docs?doc_id=${encodeURIComponent(docId)}`,
        );
        const data = await res.json().catch(() => null);
        setSnapshot(
          res.ok ? ((data?.current as SnapshotBrief | undefined) ?? null) : null,
        );
      } catch {
        setSnapshot(null);
      } finally {
        setSnapshotLoading(false);
      }
    })();
    (async () => {
      try {
        const res = await fetch(
          `/api/admin/feishu-docs?summaries=1&doc_id=${encodeURIComponent(docId)}`,
        );
        const data = await res.json().catch(() => null);
        setSummaries(
          res.ok && Array.isArray(data?.summaries)
            ? (data.summaries as SummaryRecord[])
            : [],
        );
      } catch {
        setSummaries([]);
      } finally {
        setSummariesLoading(false);
      }
    })();
  }, [docId]);

  /** @description 拉取当前文档的定时任务（wiki_url 交后端过滤，前端只展示） */
  const loadSchedules = useCallback(async () => {
    if (!wikiUrl) {
      setSchedules([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/admin/feishu-docs?schedules=1&wiki_url=${encodeURIComponent(wikiUrl)}`,
      );
      const data = await res.json();
      setSchedules(
        res.ok && Array.isArray(data.schedules)
          ? (data.schedules as ScheduleItem[])
          : [],
      );
    } catch {
      setSchedules([]);
    }
  }, [wikiUrl]);

  /** @description 挂载时拉取该文档的定时任务 */
  useEffect(() => {
    (async () => {
      await loadSchedules();
    })();
  }, [loadSchedules]);

  /** @description 启用 / 停用定时任务（乐观更新，失败回滚） */
  const toggleSchedule = useCallback(
    async (item: ScheduleItem, enabled: boolean) => {
      setSchedules((prev) =>
        prev.map((s) => (s.id === item.id ? { ...s, enabled } : s)),
      );
      try {
        const res = await fetch("/api/admin/feishu-docs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "schedule-toggle",
            schedule_id: item.id,
            enabled,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error ?? "操作失败");
        }
      } catch (err) {
        setSchedules((prev) =>
          prev.map((s) => (s.id === item.id ? { ...s, enabled: !enabled } : s)),
        );
        message.error(err instanceof Error ? err.message : "操作失败");
      }
    },
    [message],
  );

  /** @description 删除定时任务 */
  const deleteSchedule = useCallback(
    async (item: ScheduleItem) => {
      try {
        const res = await fetch("/api/admin/feishu-docs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "schedule-delete",
            schedule_id: item.id,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error ?? "删除失败");
        }
        message.success("定时任务已删除");
        await loadSchedules();
      } catch (err) {
        message.error(err instanceof Error ? err.message : "删除失败");
      }
    },
    [loadSchedules, message],
  );

  const docTitle = title || snapshot?.title || "（未命名文档）";

  return (
    <PageLayout>
      <div className="flex h-full min-h-[60vh] gap-4">
        {/* 左侧容器：上下布局（上=PDF 预览，下=定时任务设置情况） */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex items-center gap-2">
            <FileTextOutlined className="text-(--ant-color-text-secondary)" />
            <Typography.Text strong className="text-base">
              {docTitle}
            </Typography.Text>
          </div>

          {/* 上：预览文档 PDF */}
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">文档预览</span>
              {snapshot && (
                <>
                  <Tag color="blue">最近一次</Tag>
                  <Typography.Text type="secondary" className="text-xs">
                    {snapshotLabel(snapshot)}
                  </Typography.Text>
                </>
              )}
            </div>
            {snapshotLoading ? (
              <div className="flex flex-1 items-center justify-center">
                <Spin />
              </div>
            ) : snapshot?.pdf_url ? (
              <iframe
                src={snapshot.pdf_url}
                title={`snapshot-${snapshot.record_id}`}
                className="min-h-0 w-full flex-1 rounded-md border border-(--ant-color-border-secondary)"
              />
            ) : (
              <Empty
                className="flex flex-1 flex-col items-center justify-center"
                description="该文档还没有 PDF 快照，先在飞书管理页点击「总结」生成"
              />
            )}
          </div>

          {/* 下：定时任务设置情况 */}
          <div className="flex shrink-0 flex-col gap-2 rounded-lg border border-(--ant-color-border-secondary) bg-(--ant-color-bg-container) p-3">
            <div className="flex items-center gap-2">
              <ClockCircleOutlined className="text-xs text-(--ant-color-text-tertiary)" />
              <span className="text-sm font-medium">定时任务</span>
              <Typography.Text type="secondary" className="text-xs">
                共 {schedules.length} 个
              </Typography.Text>
            </div>
            <ScheduleList
              className="max-h-48"
              items={schedules}
              emptyText="该文档暂无定时任务，可在飞书管理页设置"
              emptyClassName="my-2"
              onToggle={(item, enabled) => void toggleSchedule(item, enabled)}
              onDelete={(item) => void deleteSchedule(item)}
            />
          </div>
        </div>

        {/* 右侧容器：每日摘要记录 */}
        <aside className="flex w-80 shrink-0 flex-col gap-2 rounded-lg border border-(--ant-color-border-secondary) bg-(--ant-color-bg-container) p-3">
          <span className="text-sm font-medium">每日摘要</span>
          {summariesLoading ? (
            <div className="flex flex-1 items-center justify-center">
              <Spin />
            </div>
          ) : summaries.length === 0 ? (
            <Empty
              description="暂无摘要记录"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              className="mt-6"
            />
          ) : (
            <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
              {summaries.map((s) => (
                <li
                  key={s.id}
                  className="rounded-md border border-(--ant-color-border-secondary) p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-(--ant-color-text)">
                      {fmtLocal(s.created_at)}
                    </span>
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      onClick={() => setActiveSummary(s)}
                    >
                      查看
                    </Button>
                  </div>
                  <div className="mt-1 truncate text-xs text-(--ant-color-text)">
                    {s.summary?.title || "（无标题）"}
                  </div>
                  <div className="truncate text-[11px] text-(--ant-color-text-tertiary)">
                    {s.model || "—"}
                    {s.elapsed_ms != null &&
                      ` · 耗时 ${(s.elapsed_ms / 1000).toFixed(1)} 秒`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {/* 摘要弹窗：概述 / 内容要点 / 待办（与 AI 总结弹窗同结构） */}
      <Modal
        open={activeSummary !== null}
        title={
          <span>
            每日摘要：{docTitle}
            {activeSummary?.model && (
              <span className="ml-2 text-xs font-normal text-(--ant-color-text-tertiary)">
                {activeSummary.model}
              </span>
            )}
            {activeSummary?.elapsed_ms != null && (
              <span className="ml-2 text-xs font-normal text-(--ant-color-text-tertiary)">
                耗时 {(activeSummary.elapsed_ms / 1000).toFixed(1)} 秒
              </span>
            )}
          </span>
        }
        footer={null}
        width={760}
        onCancel={() => setActiveSummary(null)}
      >
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-auto">
          <div>
            <Typography.Title level={5} className="mb-1">
              概述
            </Typography.Title>
            <p className="text-sm leading-6 text-(--ant-color-text)">
              {activeSummary?.summary?.overview || "（无概述内容）"}
            </p>
          </div>
          <div>
            <Typography.Title level={5} className="mb-1">
              内容要点
            </Typography.Title>
            {activeSummary?.summary?.key_points.length ? (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-6 text-(--ant-color-text)">
                {activeSummary.summary.key_points.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            ) : (
              <Empty
                description="无内容要点"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            )}
          </div>
          {activeSummary?.summary?.action_items.length ? (
            <div>
              <Typography.Title level={5} className="mb-1">
                待办 / 行动项
              </Typography.Title>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-6 text-(--ant-color-warning)">
                {activeSummary.summary.action_items.map((p, i) => (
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
    </PageLayout>
  );
}

export default function AdminDocDailyPage() {
  // useSearchParams 需包在 Suspense 内，否则静态预渲染阶段构建报错
  return (
    <Suspense
      fallback={
        <PageLayout>
          <div className="flex h-full items-center justify-center">
            <Spin />
          </div>
        </PageLayout>
      }
    >
      <DocDailyContent />
    </Suspense>
  );
}
