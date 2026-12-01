"use client";

import { useCallback, useEffect, useState } from "react";
import {
  App as AntApp,
  Form,
  InputNumber,
  Modal,
  Radio,
  Select,
  Space,
  Switch,
  Tag,
  TimePicker,
  Typography,
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import ScheduleList, {
  WEEKDAY_OPTIONS,
  type ScheduleItem,
} from "@/components/feishu/ScheduleList";

/**
 * @description 行级定时总结任务弹窗：左侧新建/覆盖表单，右侧实时查询该文档已有任务
 *   （打开与启停/删除后都会发起请求刷新）。任务以 wiki 节点 token 为键（同文档覆盖保存），
 *   由 Python 端调度器按频率触发快照 + AI 总结 + 邮件发送
 */

/** @description 定时总结任务表单值（time 为 dayjs 对象，提交前格式化为 HH:mm） */
export type ScheduleFormValues = {
  model: string;
  frequency: "daily" | "weekly" | "monthly";
  time: Dayjs;
  weekday?: number;
  month_day?: number;
  enabled: boolean;
};

/** @description 总结模型下拉选项（与后端 agents.llm.ALLOWED_MODELS 白名单对齐） */
export const MODEL_OPTIONS = [
  {
    value: "gemini-3.6-flash",
    label: "Gemini 3.6 Flash",
    desc: "上一代通用 Flash 模型，适合常规自动化与多模态任务",
  },
  {
    value: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    desc: "高吞吐、低延迟，适合文档解析与轻量级 Agent 子任务",
  },
  {
    value: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash-Lite（默认）",
    desc: "当前默认模型",
  },
];

export default function ScheduleModal({
  target,
  summaryModel,
  onSaved,
  onClose,
}: {
  /** 弹窗目标文档（wiki 节点 token + 标题）；null = 关闭 */
  target: { nodeToken: string; title: string } | null;
  /** 新建任务表单的默认总结模型（与页面顶部模型选择联动） */
  summaryModel: string;
  /** 保存/启停/删除成功后回调：页面据此刷新全局任务列表（驱动「定时任务」列与筛选） */
  onSaved: () => void;
  /** 关闭弹窗（页面据此清空 target 并强制刷新全局任务列表） */
  onClose: () => void;
}) {
  const { message } = AntApp.useApp();
  // 右侧面板：当前文档已有定时任务的查询结果（null = 查询中）
  const [rowSchedules, setRowSchedules] = useState<ScheduleItem[] | null>(null);
  const [scheduleForm] = Form.useForm<ScheduleFormValues>();
  // 执行频率（用于条件渲染每周 / 每月执行日）
  const scheduleFrequency = Form.useWatch("frequency", scheduleForm);

  /** @description 查询当前文档已有的定时任务（后端按 wiki_url 过滤） */
  const loadRowSchedules = useCallback(async (nodeToken: string) => {
    setRowSchedules(null);
    try {
      const res = await fetch(
        `/api/admin/feishu-docs?schedules=1&wiki_url=${encodeURIComponent(nodeToken)}`,
      );
      const data = await res.json();
      setRowSchedules(
        res.ok && Array.isArray(data.schedules)
          ? (data.schedules as ScheduleItem[])
          : [],
      );
    } catch {
      setRowSchedules([]);
    }
  }, []);

  // 打开弹窗（target 变化）时重置表单并立即查询已有任务
  useEffect(() => {
    if (!target) return;
    scheduleForm.resetFields();
    void loadRowSchedules(target.nodeToken);
  }, [target, scheduleForm, loadRowSchedules]);

  /** @description 保存行级定时总结任务：wiki_url 存节点 token（调度端 parse_wiki_link 兼容裸 token） */
  const saveSchedule = useCallback(
    async (values: ScheduleFormValues) => {
      if (!target) return;
      try {
        const res = await fetch("/api/admin/feishu-docs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "schedule-save",
            wiki_url: target.nodeToken,
            title: target.title,
            model: values.model,
            frequency: values.frequency,
            time: values.time.format("HH:mm"),
            weekday:
              values.frequency === "weekly" ? (values.weekday ?? null) : null,
            month_day:
              values.frequency === "monthly"
                ? (values.month_day ?? null)
                : null,
            enabled: values.enabled,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "保存定时任务失败");
        message.success("定时总结任务已保存，到期将自动总结并发送邮件");
        onSaved();
        onClose();
      } catch (err) {
        message.error(err instanceof Error ? err.message : "保存定时任务失败");
      }
    },
    [target, onSaved, onClose, message],
  );

  /** @description 启用 / 停用定时任务（乐观更新右侧面板，成功后刷新面板与全局列表） */
  const toggleSchedule = useCallback(
    async (item: ScheduleItem, enabled: boolean) => {
      setRowSchedules((prev) =>
        (prev ?? []).map((s) => (s.id === item.id ? { ...s, enabled } : s)),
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
        if (target) void loadRowSchedules(target.nodeToken);
        onSaved();
      } catch (err) {
        setRowSchedules((prev) =>
          (prev ?? []).map((s) =>
            s.id === item.id ? { ...s, enabled: !enabled } : s,
          ),
        );
        message.error(err instanceof Error ? err.message : "操作失败");
      }
    },
    [target, loadRowSchedules, onSaved, message],
  );

  /** @description 删除定时任务（成功后刷新右侧面板与全局列表） */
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
        if (target) void loadRowSchedules(target.nodeToken);
        onSaved();
      } catch (err) {
        message.error(err instanceof Error ? err.message : "删除失败");
      }
    },
    [target, loadRowSchedules, onSaved, message],
  );

  return (
    <Modal
      open={target !== null}
      title={`定时总结任务：${target?.title ?? ""}`}
      width={880}
      okText="保存"
      cancelText="关闭"
      onOk={() => scheduleForm.submit()}
      onCancel={onClose}
    >
      <div className="flex max-h-[70vh] gap-5 overflow-auto">
        {/* 左：新建 / 覆盖表单（同文档覆盖保存） */}
        <div className="min-w-0 flex-1">
          <Form<ScheduleFormValues>
            form={scheduleForm}
            layout="vertical"
            requiredMark={false}
            initialValues={{
              model: summaryModel,
              frequency: "daily",
              time: dayjs("09:00", "HH:mm"),
              enabled: true,
            }}
            onFinish={saveSchedule}
          >
            <Form.Item label="任务内容">
              <Space size={8}>
                <Tag color="blue">AI 总结</Tag>
                <Typography.Text type="secondary" className="text-xs">
                  定时对该文档生成快照并 AI 总结、发送邮件（保存同文档覆盖）
                </Typography.Text>
              </Space>
            </Form.Item>
            <Form.Item
              label="总结模型"
              name="model"
              rules={[{ required: true, message: "请选择总结模型" }]}
            >
              <Select
                options={MODEL_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                  title: o.desc,
                }))}
              />
            </Form.Item>
            <Form.Item label="执行频率" name="frequency">
              <Radio.Group
                optionType="button"
                options={[
                  { value: "daily", label: "每天" },
                  { value: "weekly", label: "每周" },
                  { value: "monthly", label: "每月" },
                ]}
              />
            </Form.Item>
            {scheduleFrequency === "weekly" && (
              <Form.Item
                label="执行日"
                name="weekday"
                preserve={false}
                rules={[{ required: true, message: "请选择星期" }]}
              >
                <Select options={WEEKDAY_OPTIONS} style={{ width: 120 }} />
              </Form.Item>
            )}
            {scheduleFrequency === "monthly" && (
              <Form.Item
                label="执行日"
                name="month_day"
                preserve={false}
                extra="1~28 号，避开月末缺失"
                rules={[{ required: true, message: "请输入日期" }]}
              >
                <InputNumber min={1} max={28} style={{ width: 120 }} />
              </Form.Item>
            )}
            <Form.Item
              label="执行时间"
              name="time"
              rules={[{ required: true, message: "请选择执行时间" }]}
            >
              <TimePicker
                format="HH:mm"
                minuteStep={5}
                style={{ width: 120 }}
              />
            </Form.Item>
            <Form.Item
              label="保存后启用"
              name="enabled"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </Form>
        </div>
        {/* 右：打开弹窗时发起请求，查询该文档已设置的定时任务 */}
        <div className="w-60 shrink-0 rounded-md border border-(--ant-color-border-secondary) p-2">
          <span className="text-sm font-medium">已设置的定时任务</span>
          <ScheduleList
            className="mt-2"
            items={rowSchedules ?? []}
            loading={rowSchedules === null}
            emptyText="该文档还没有定时任务"
            emptyClassName="mt-8"
            onToggle={(item, enabled) => void toggleSchedule(item, enabled)}
            onDelete={(item) => void deleteSchedule(item)}
          />
        </div>
      </div>
    </Modal>
  );
}
