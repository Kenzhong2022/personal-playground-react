"use client";

import { useCallback, useState, type ReactNode } from "react";
import {
  Empty,
  Spin,
  Table,
  type TableColumnsType,
  type TablePaginationConfig,
  type TableProps,
} from "antd";

/**
 * @description 业务通用「按数据懒加载展开」表格：
 *   - 行是否可展开由数据驱动（isExpandable：wiki 看 has_child、drive 看文件夹类型）；
 *   - 展开时调用业务自定义的 loadChildren 拉取直属子行，子行渲染同一组件，可无限逐级下钻；
 *   - 子行结果按父行 key 缓存在组件内部（已加载的行收起再展开不重复请求）；
 *   - 加载失败（含限流 429）不缓存结果，收起再展开自动重试。
 *   约定：被标记可展开的行就一定有子节点——展开后返回空数组说明数据标记
 *   与实际不符，按「疑似数据异常」提示，而非正常业务空态。
 */

type Props<T extends object> = {
  rowKey: (row: T) => string;
  columns: TableColumnsType<T>;
  rows: T[];
  /** @description 数据驱动：该行是否可展开；不传则整表为平铺模式 */
  isExpandable?: (row: T) => boolean;
  /** @description 业务触发行为：展开某行时拉取其直属子行（失败应 reject） */
  loadChildren: (row: T) => Promise<T[]>;
  /** @description 顶层空态文案 */
  emptyText?: ReactNode;
  size?: "small" | "middle" | "large";
  pagination?: TablePaginationConfig | false;
  loading?: boolean;
};

export default function LazyExpandableTable<T extends object>({
  rowKey,
  columns,
  rows,
  isExpandable,
  loadChildren,
  emptyText,
  size = "large",
  pagination,
  loading,
}: Props<T>) {
  // 已加载的子行，key = 父行 key；undefined = 未加载
  const [childrenMap, setChildrenMap] = useState<Record<string, T[]>>({});
  // 加载失败的父行 key：不写入 childrenMap，收起再展开即可重试
  const [failedKeys, setFailedKeys] = useState<Set<string>>(new Set());
  // 正在加载子行的父行 key（同一时刻最多一个）
  const [loadingKey, setLoadingKey] = useState<string | null>(null);

  const runLoad = useCallback(
    async (row: T) => {
      const key = rowKey(row);
      setLoadingKey(key);
      try {
        const children = await loadChildren(row);
        setChildrenMap((prev) => ({ ...prev, [key]: children }));
        setFailedKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      } catch {
        // 失败不写入 childrenMap：保持 undefined，收起再展开即可重试
        setFailedKeys((prev) => new Set(prev).add(key));
      } finally {
        setLoadingKey(null);
      }
    },
    [loadChildren, rowKey],
  );

  /** @description 展开区内容：失败态 / 加载中 / 疑似数据异常 / 递归子表格 */
  const renderChildren = (row: T): ReactNode => {
    const key = rowKey(row);
    if (failedKeys.has(key))
      return (
        <Empty
          description="加载失败（可能触发了限流），收起再展开可重试"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      );
    const children = childrenMap[key];
    if (children === undefined || loadingKey === key)
      return <Spin size="small" />;
    if (children.length === 0)
      // 可展开的行必有子节点：空数组说明数据标记与实际不符，按异常处理
      return (
        <Empty
          description="该行标记可展开但未返回子节点，疑似数据异常"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      );
    return (
      <LazyExpandableTable<T>
        rowKey={rowKey}
        columns={columns}
        rows={children}
        isExpandable={isExpandable}
        loadChildren={loadChildren}
        size="small"
        pagination={false}
      />
    );
  };

  const expandable: TableProps<T>["expandable"] | undefined = isExpandable
    ? {
        expandedRowRender: renderChildren,
        rowExpandable: (row: T) => isExpandable(row),
        onExpand: (expanded: boolean, row: T) => {
          if (expanded && childrenMap[rowKey(row)] === undefined)
            void runLoad(row);
        },
      }
    : undefined;

  return (
    <Table<T>
      rowKey={rowKey}
      size={size}
      columns={columns}
      dataSource={rows}
      loading={loading}
      pagination={pagination}
      expandable={expandable}
      locale={{ emptyText: emptyText ?? <Empty description="暂无数据" /> }}
    />
  );
}
