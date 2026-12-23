"use client";

import { useCallback, useEffect, useState } from "react";
import { HeartOutlined, SearchOutlined } from "@ant-design/icons";
import {
  App as AntApp,
  Avatar,
  Empty,
  Image as AntImage,
  Masonry,
  Modal,
  Spin,
} from "antd";
import dayjs from "dayjs";
import PageLayout from "@/components/PageLayout";
import XhsLayout from "@/components/xhs/XhsLayout";
import XhsNoteCard, { type XhsNote } from "@/components/xhs/XhsNoteCard";

/**
 * @description 小红书 / 客户端首页：XhsLayout 三段布局——顶部栏（首页场景）+
 *   中间两列瀑布流笔记卡片 + 底部 Tab 栏；发布 / 我 两个场景为占位。
 *   笔记数据来自 /api/admin/xhs-posts（管理端维护的帖子），三频道现阶段同源同数据
 */

type XhsPostListItem = {
  id: string | number;
  title: string;
  cover_url: string;
  author_nickname: string;
  author_avatar_url: string | null;
  like_count: number;
  created_at: string;
};

/** @description 笔记详情（点击卡片按 id 请求），正文与正文图片仅在详情返回 */
type XhsPostDetail = XhsPostListItem & {
  content: string | null;
  images: string[] | null;
  updated_at: string;
};

/** 首页顶部频道：小红书经典三选一（居中排布，激活态加粗深色） */
const HOME_CHANNELS = ["关注", "发现", "附近"];

const FEED_LIMIT = 20;

export default function XhsClientPage() {
  const { message } = AntApp.useApp();
  const [activeTab, setActiveTab] = useState("home");
  const [homeChannel, setHomeChannel] = useState("发现");
  const [notes, setNotes] = useState<XhsNote[]>([]);
  const [loading, setLoading] = useState(true);
  // 详情弹窗：请求期间 Modal 内显示 Spin
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<XhsPostDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/admin/xhs-posts?offset=0&limit=${FEED_LIMIT}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "加载笔记失败");
      const items = (Array.isArray(data.items) ? data.items : []) as
        XhsPostListItem[];
      setNotes(
        items.map((item) => ({
          id: String(item.id),
          title: item.title,
          cover: item.cover_url,
          author: item.author_nickname,
          likes: item.like_count,
        })),
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : "加载笔记失败");
      setNotes([]);
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    // 首次加载与切换频道：三频道同源同数据，仅真实触发请求展示加载过程；
    // loading 置位是外部数据同步的一部分
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadFeed();
  }, [loadFeed, homeChannel]);

  /** @description 点击笔记卡片：按 id 请求详情后弹出 Modal */
  const openDetail = useCallback(
    async (noteId: string) => {
      setDetailOpen(true);
      setDetail(null);
      setDetailLoading(true);
      try {
        const res = await fetch(`/api/admin/xhs-posts/${noteId}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "加载笔记详情失败");
        setDetail((data as { post: XhsPostDetail }).post);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "加载笔记详情失败");
        setDetailOpen(false);
      } finally {
        setDetailLoading(false);
      }
    },
    [message],
  );

  return (
    <PageLayout>
      <div className="h-full flex justify-center items-center flex-col">
        <XhsLayout
          topBar={
            activeTab === "home" ? (
              <div className="relative flex w-full items-center justify-center">
                {HOME_CHANNELS.map((channel) => (
                  <button
                    key={channel}
                    type="button"
                    onClick={() => setHomeChannel(channel)}
                    className={`px-3 text-sm transition-colors ${
                      homeChannel === channel
                        ? "font-medium text-(--ant-color-text-heading)"
                        : "text-(--ant-color-text-tertiary)"
                    }`}
                  >
                    {channel}
                  </button>
                ))}
                <SearchOutlined className="text-(--ant-color-text-tertiary) absolute right-4 cursor-pointer" />
              </div>
            ) : undefined
          }
          activeTab={activeTab}
          onTabChange={setActiveTab}
        >
          {activeTab === "home" ? (
            loading ? (
              /* 加载中：中间区域居中 Spin */
              <div className="flex h-full items-center justify-center">
                <Spin />
              </div>
            ) : notes.length === 0 ? (
              /* 空态：请求失败（已提示）或后台暂无帖子 */
              <div className="flex h-full items-center justify-center">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无笔记"
                />
              </div>
            ) : (
              /* 首页场景：两列瀑布流笔记卡片，点击卡片弹出详情 */
              <div className="p-2">
                <Masonry
                  columns={2}
                  gutter={8}
                  fresh
                  items={notes.map((note) => ({
                    key: note.id,
                    data: note,
                  }))}
                  itemRender={({ data }) => (
                    <div
                      className="cursor-pointer"
                      onClick={() => void openDetail(data.id)}
                    >
                      <XhsNoteCard note={data} />
                    </div>
                  )}
                />
              </div>
            )
          ) : (
            /* 发布 / 我：占位场景 */
            <div className="flex h-full items-center justify-center">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  activeTab === "publish" ? "发布功能规划中" : "我的功能规划中"
                }
              />
            </div>
          )}
        </XhsLayout>
      </div>

      {/* 笔记详情弹窗：渲染在手机框外层（Modal 传送门），宽度用默认适度调整 */}
      <Modal
        open={detailOpen}
        title={detail?.title ?? "笔记详情"}
        footer={null}
        width={520}
        onCancel={() => setDetailOpen(false)}
        destroyOnHidden
      >
        {detailLoading || !detail ? (
          <div className="flex items-center justify-center py-16">
            <Spin />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* 作者 + 点赞 */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Avatar size={28} src={detail.author_avatar_url || undefined}>
                  {detail.author_nickname.slice(0, 1)}
                </Avatar>
                <span className="text-sm text-(--ant-color-text-secondary)">
                  {detail.author_nickname}
                </span>
              </div>
              <span className="flex items-center gap-1 text-sm text-(--ant-color-text-tertiary)">
                <HeartOutlined />
                {detail.like_count}
              </span>
            </div>
            {/* 正文 */}
            {detail.content && (
              <div className="whitespace-pre-wrap text-sm text-(--ant-color-text)">
                {detail.content}
              </div>
            )}
            {/* 正文图片：多图纵向排列，可点击放大 */}
            {detail.images && detail.images.length > 0 && (
              <AntImage.PreviewGroup>
                <div className="flex flex-col gap-2">
                  {detail.images.map((src) => (
                    <AntImage
                      key={src}
                      src={src}
                      alt="笔记图片"
                      className="w-full object-contain"
                      styles={{ root: { width: "100%" } }}
                    />
                  ))}
                </div>
              </AntImage.PreviewGroup>
            )}
            {/* 发布时间：ISO 转 local 展示 */}
            <div className="text-xs text-(--ant-color-text-quaternary)">
              发布于 {dayjs(detail.created_at).format("YYYY-MM-DD HH:mm")}
            </div>
          </div>
        )}
      </Modal>
    </PageLayout>
  );
}
