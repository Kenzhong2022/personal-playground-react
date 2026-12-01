"use client";

import { useCallback, useEffect, useState } from "react";
import { App as AntApp } from "antd";

/**
 * @description 飞书授权门状态钩子（文档管理 / 对话管理子页共用）：
 *   挂载时查询当前登录用户是否已授权飞书（auth-status）；
 *   startAuth 走 oauth-start 生成授权链接后整页跳转飞书授权页，
 *   回调路由换 token 落库后 302 回文档管理页并带 ?feishu_auth= 结果标志
 */
export function useFeishuAuthGate() {
  // antd 全局 message 提示 API（由 App 上下文提供，用于错误提示）
  const { message } = AntApp.useApp();
  // null = 状态查询中；false = 未授权；true = 已授权
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  // 「去授权」按钮 loading（跳转飞书授权页前阻止重复点击）
  const [authorizing, setAuthorizing] = useState(false);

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

  // 挂载即查询授权状态（重新授权走整页跳转，回来后组件重新挂载自然重查）
  useEffect(() => {
    (async () => {
      await loadStatus();
    })();
  }, [loadStatus]);

  return { authorized, authorizing, startAuth };
}
