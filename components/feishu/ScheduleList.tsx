"use client";

import { Button, Empty, Spin, Switch } from "antd";
import { DeleteOutlined } from "@ant-design/icons";

/**
 * @description 飞书定时总结任务列表（跨页面共享）：doc-daily 日报页的「定时任务」
 *   区块与 feishu-manager 的 ScheduleModal 右侧面板均使用。列表行为一致——
 *   每行展示频率摘要 + 上次执行时间，附启用开关与删除按钮；
 *   数据获取与启停/删除的 API 调用由调用方负责，本组件只做展示。
 *   归档于 components/feishu/：飞书专属业务组件目录
 */

/** @description 定时总结任务（服务端 report_schedules 表行；行级任务 wiki_url 存节点 token） */
export type ScheduleItem = {
  id: string;
  wiki_url: string;
  title: string | null;
  task_type: string;
  model: string;
  frequency: "daily" | "weekly" | "monthly";
  time: string;
  weekday: number | null;
  month_day: number | null;
  enabled: boolean;
  last_run_at: string | null;
  created_at: string;
};

export const WEEKDAY_OPTIONS = [
  { value: 1, label: "周一" },
  { value: 2, label: "周二" },
  { value: 3, label: "周三" },
  { value: 4, label: "周四" },
  { value: 5, label: "周五" },
  { value: 6, label: "周六" },
  { value: 7, label: "周日" },
];

/** @description scheduleLabel 只关心这几个字段 */
type ScheduleLike = Pick<
  ScheduleItem,
  "frequency" | "time" | "weekday" | "month_day" | "model" | "enabled"
>;

/** @description 定时任务的一句话摘要（列表行展示用） */
export const scheduleLabel = (d: ScheduleLike) => {
  const when =
    d.frequency === "daily"
      ? "每天"
      : d.frequency === "weekly"
        ? `每周${
            WEEKDAY_OPTIONS.find((w) => w.value === d.weekday)?.label.slice(1) ??
            ""
          }`
        : `每月 ${d.month_day} 号`;
  return `${when} ${d.time} · ${d.model}${d.enabled ? "" : " · 已停用"}`;
};

/** @description 定时任务列表：加载态 / 空态 / 任务行（启停 + 删除） */
export default function ScheduleList({
  items,
  loading = false,
  emptyText = "暂无定时任务",
  emptyClassName,
  className,
  onToggle,
  onDelete,
}: {
  /** 任务列表 */
  items: ScheduleItem[];
  /** 加载中展示转圈（调用方查询任务时置 true） */
  loading?: boolean;
  /** 空列表文案（不同页面语境不同） */
  emptyText?: string;
  /** 空态额外 className（对齐调用方布局间距） */
  emptyClassName?: string;
  /** 列表根元素 className（调用方布局间距 / 高度限制） */
  className?: string;
  /** 启用 / 停用回调（调用方实现 API 调用与乐观更新） */
  onToggle: (item: ScheduleItem, enabled: boolean) => void;
  /** 删除回调 */
  onDelete: (item: ScheduleItem) => void;
}) {
  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Spin />
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <Empty
        description={emptyText}
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        className={emptyClassName}
      />
    );
  }
  return (
    <ul className={`flex flex-col gap-1 overflow-auto ${className ?? ""}`}>
      {items.map((s) => (
        <li key={s.id}>
          <div className="group flex w-full items-center rounded-md px-2 py-1.5 transition-colors hover:bg-(--ant-color-fill-tertiary)">
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-(--ant-color-text)">
                {scheduleLabel(s)}
              </div>
              <div className="truncate text-[11px] text-(--ant-color-text-tertiary)">
                上次执行：
                {s.last_run_at
                  ? s.last_run_at.slice(0, 16).replace("T", " ")
                  : "尚未执行"}
              </div>
            </div>
            <Switch
              size="small"
              checked={s.enabled}
              className="ml-1 shrink-0"
              onChange={(v) => onToggle(s, v)}
            />
            <Button
              type="text"
              size="small"
              icon={<DeleteOutlined />}
              className="ml-1 shrink-0 text-(--ant-color-text-quaternary) opacity-0 transition-opacity group-hover:opacity-100"
              title="删除该任务"
              onClick={() => onDelete(s)}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
