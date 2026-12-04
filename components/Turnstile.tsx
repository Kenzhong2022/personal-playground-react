"use client";

import { useEffect, useRef } from "react";
import { useThemeMode } from "@/hooks/useThemeMode";

// Turnstile 站点密钥（公开值，仅用于前端渲染组件，不涉及验证能力）
const SITE_KEY = "0x4AAAAAAGGlQTWbjhEZGFdF";

type TurnstileApi = {
  render: (el: HTMLElement, params: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __onTurnstileLoad?: () => void;
  }
}

// 脚本加载单例：页面同时挂载多个组件实例时只注入一份 api.js，
// 否则两份脚本各自触发 onload / challenge，产生双倍请求
let scriptLoadPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (!scriptLoadPromise) {
    scriptLoadPromise = new Promise((resolve) => {
      window.__onTurnstileLoad = resolve;
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__onTurnstileLoad";
      script.async = true;
      document.head.appendChild(script);
    });
  }
  return scriptLoadPromise;
}

/**
 * @description Cloudflare Turnstile 人机验证组件（显式渲染）：
 *              token 通过 onToken 上抛，验证过期 / 出错时置空；
 *              resetKey 变化时重置组件（令牌一次性消费，每次提交失败后需重取）；
 *              主题跟随应用暗色模式（useThemeMode），Turnstile 不支持就地换肤，
 *              dark 变化时移除旧实例按新主题重渲染
 * @param action 与后端 siteverify 约定的动作标识（login / register / send_code）
 * @param onToken token 变化回调；null 表示当前没有可用令牌
 * @param resetKey 变更触发组件重置（重新 challenge）
 * @param size widget 尺寸：normal 固定 300x65 / compact 150x140 /
 *              flexible 撑满容器宽度（最小 300px，高 65px），配合
 *              className 控制容器宽度实现自适应
 * @param className 容器 div 的样式类（flexible 模式下借它控制宽度）
 */
export default function Turnstile({
  action,
  onToken,
  resetKey = 0,
  size = "flexible",
  className,
}: {
  action: string;
  onToken: (token: string | null) => void;
  resetKey?: number;
  size?: "normal" | "compact" | "flexible";
  className?: string;
}) {
  const { dark } = useThemeMode();
  // render 的目标容器：widget 的 DOM 挂载点
  const containerRef = useRef<HTMLDivElement>(null);
  // render 返回的 widget id：用于 reset / remove；null 表示尚未渲染成功
  const widgetIdRef = useRef<string | null>(null);
  // onToken 的最新值：challenge 回调闭包只创建一次，经 ref 转发避免捕获过期回调
  const onTokenRef = useRef(onToken);

  // 同步最新回调到 ref：challenge 回调闭包始终调用最新 onToken
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  // 加载 / 渲染：脚本全局只注入一次，onload 回调渲染本组件实例；
  // dark 变化（切主题）→ effect 重跑，cleanup 先移除旧实例并清空 token，
  // 再按新主题重新 challenge
  useEffect(() => {
    let cancelled = false;
    const render = () => {
      if (cancelled || !containerRef.current || widgetIdRef.current !== null) {
        return;
      }
      widgetIdRef.current = window.turnstile!.render(containerRef.current, {
        sitekey: SITE_KEY,
        theme: dark ? "dark" : "light",
        size,
        action,
        callback: (token: string) => onTokenRef.current(token),
        "expired-callback": () => onTokenRef.current(null),
        "error-callback": () => onTokenRef.current(null),
      });
    };

    if (window.turnstile) {
      render();
    } else {
      void loadTurnstileScript().then(() => {
        if (!cancelled) render();
      });
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current !== null) {
        window.turnstile?.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
      onTokenRef.current(null);
    };
  }, [action, dark, size]);

  // resetKey 变化（提交失败后）→ 重置组件重新获取令牌
  useEffect(() => {
    if (resetKey === 0 || widgetIdRef.current === null) return;
    window.turnstile?.reset(widgetIdRef.current);
    onTokenRef.current(null);
  }, [resetKey]);

  // size 变化同样无法就地更新（与主题同理），依赖数组触发移除重渲染
  return <div ref={containerRef} className={className} />;
}
