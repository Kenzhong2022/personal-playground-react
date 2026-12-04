"use client";

import { useEffect, useRef } from "react";

/**
 * @description 递归深入 open shadow DOM 查找元素：rtk-meeting 及其内部组件
 *   全部走 shadow 渲染，常规 document.querySelector 拿不到内部结构
 */
function deepQuerySelector(
  root: Document | ShadowRoot,
  selector: string,
): Element | null {
  const direct = root.querySelector(selector);
  if (direct) return direct;
  for (const el of root.querySelectorAll("*")) {
    const shadow = (el as HTMLElement).shadowRoot;
    if (shadow) {
      const found = deepQuerySelector(shadow, selector);
      if (found) return found;
    }
  }
  return null;
}

/** rtk-participants-audio Stencil 组件实例上经 RTKAudio 持有的播放元素（私有字段） */
type RtkAudioHost = HTMLElement & {
  audio?: { audio?: HTMLAudioElement | null } | null;
};

/**
 * @description 扬声器音量同步：把 0-100 的音量应用到会议混流 audio 元素上。
 *   SDK 未暴露音量 API，播放元素由官方 UI 在 meeting=joined 后渲染
 *   （不在 DOM 中、藏在组件实例里），按 300ms 轮询定位，定位成功后停止；
 *   音量变化即时重设；组件实例被重建（如重连）时经 isConnected 判定失效重新定位
 */
export function useSpeakerVolume(volume: number) {
  const hostRef = useRef<RtkAudioHost | null>(null);

  useEffect(() => {
    const locate = (): HTMLAudioElement | null => {
      // 缓存的宿主可能已被重建：失效则重新查找
      if (hostRef.current && !hostRef.current.isConnected) {
        hostRef.current = null;
      }
      const host = (hostRef.current ??
        (deepQuerySelector(
          document,
          "rtk-participants-audio",
        ) as RtkAudioHost | null)) as RtkAudioHost | null;
      if (!host) return null;
      hostRef.current = host;
      return host.audio?.audio ?? null;
    };

    const apply = () => {
      const el = locate();
      if (el) el.volume = Math.min(1, Math.max(0, volume / 100));
      return el !== null;
    };

    if (apply()) return;
    // 播放元素有挂载延迟（join 后才渲染），轮询直到就位
    let tries = 0;
    const timer = window.setInterval(() => {
      if (apply() || ++tries > 100) window.clearInterval(timer);
    }, 300);
    return () => window.clearInterval(timer);
  }, [volume]);
}
