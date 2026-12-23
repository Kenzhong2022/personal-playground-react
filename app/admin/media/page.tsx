"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  App as AntApp,
  Breadcrumb,
  Button,
  Empty,
  Input,
  Masonry,
  Modal,
  Popconfirm,
  Spin,
  Tooltip,
  Upload,
} from "antd";
import {
  DeleteOutlined,
  FolderAddOutlined,
  ReloadOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { copyText } from "@/lib/clipboard";
import PageLayout from "@/components/PageLayout";
import MediaCard, { type MediaItem } from "@/components/media/MediaCard";
import MediaFolderCard from "@/components/media/MediaFolderCard";

/**
 * @description 后台媒体管理：对 Supabase Storage media 桶（公开读）的图片 / 视频 /
 *   音频做增删改查——上传、重命名 / 移动、删除、复制公开链接、文件夹导航与预览。
 *   数据走 /api/admin/media（登录门禁 + 转发 Python 服务端 service key 操作），
 *   前端不接触 Supabase 凭证
 */

type MediaBreadcrumb = {
  /** @description 导航用 prefix（以 / 结尾，根目录为空串） */
  path: string;
  /** @description 后端解码后的展示名 */
  name: string;
};

const ROOT_BREADCRUMB: MediaBreadcrumb[] = [{ path: "", name: "media" }];

export default function AdminMediaPage() {
  const { message, modal } = AntApp.useApp();
  const [prefix, setPrefix] = useState("");
  const [items, setItems] = useState<MediaItem[]>([]);
  // 面包屑链路由后端解码返回，前端仅渲染
  const [breadcrumbs, setBreadcrumbs] =
    useState<MediaBreadcrumb[]>(ROOT_BREADCRUMB);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(0);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [renaming, setRenaming] = useState<MediaItem | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameSaving, setRenameSaving] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderSaving, setFolderSaving] = useState(false);
  // 当前选中的文件夹路径：单击切换选中，导航离开或删除后清空
  const [selectedFolderPath, setSelectedFolderPath] = useState<string | null>(
    null,
  );
  // 上传后刷新去抖：多个文件连续上传完成时只在最后一个完成后刷新一次
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchList = useCallback(
    async (targetPrefix: string) => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/admin/media?prefix=${encodeURIComponent(targetPrefix)}`,
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "读取媒体列表失败");
        setItems(Array.isArray(data.items) ? data.items : []);
        setBreadcrumbs(
          Array.isArray(data.breadcrumbs) ? data.breadcrumbs : ROOT_BREADCRUMB,
        );
      } catch (err) {
        message.error(err instanceof Error ? err.message : "读取媒体列表失败");
        setItems([]);
        setBreadcrumbs(ROOT_BREADCRUMB);
      } finally {
        setLoading(false);
      }
    },
    [message],
  );

  useEffect(() => {
    // 首次与切换文件夹时同步拉取列表；loading 置位是外部数据同步的一部分
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchList(prefix);
  }, [prefix, fetchList]);

  /** @description 上传完成后的合并刷新：300ms 内的多个完成只触发一次列表重取 */
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      void fetchList(prefix);
    }, 300);
  }, [fetchList, prefix]);

  /** @description antd Upload customRequest：multipart 转发到上传路由 */
  const customUpload = useCallback(
    (options: {
      file: unknown;
      onSuccess?: () => void;
      onError?: (err: Error) => void;
    }) => {
      const formData = new FormData();
      formData.append("file", options.file as File);
      formData.append("prefix", prefix);
      setUploading((n) => n + 1);
      fetch("/api/admin/media/upload", { method: "POST", body: formData })
        .then(async (res) => {
          const data = (await res.json().catch(() => null)) as {
            error?: string;
          };
          if (!res.ok) throw new Error(data?.error ?? "上传失败");
          options.onSuccess?.();
          // 展示名 = 原始文件名（中文名在存储层编码为合法 key，列表时还原）
          message.success(`已上传 ${(options.file as File).name}`);
        })
        .catch((err: Error) => {
          options.onError?.(err);
          message.error(err.message);
        })
        .finally(() => {
          setUploading((n) => n - 1);
          scheduleRefresh();
        });
    },
    [message, prefix, scheduleRefresh],
  );

  const copyLink = useCallback(
    async (item: MediaItem) => {
      if (await copyText(item.publicUrl ?? ""))
        message.success("公开链接已复制");
      else message.error("复制失败，请手动复制");
    },
    [message],
  );

  const openRename = useCallback((item: MediaItem) => {
    setRenaming(item);
    setRenameValue(item.displayName ?? item.name);
  }, []);

  /** @description 单击文件夹卡片：再次点击同一卡片取消选中 */
  const toggleFolderSelect = useCallback((item: MediaItem) => {
    setSelectedFolderPath((prev) => (prev === item.path ? null : item.path));
  }, []);

  const openCreateFolder = useCallback(() => {
    setFolderName("");
    setCreatingFolder(true);
  }, []);

  const submitCreateFolder = useCallback(async () => {
    const name = folderName.trim();
    if (!name) {
      setCreatingFolder(false);
      return;
    }
    setFolderSaving(true);
    try {
      const res = await fetch("/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-folder", name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "创建文件夹失败");
      message.success(`已创建文件夹 ${name}`);
      setCreatingFolder(false);
      void fetchList(prefix);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "创建文件夹失败");
    } finally {
      setFolderSaving(false);
    }
  }, [fetchList, folderName, message, prefix]);

  /** @description 执行重命名请求（文件与文件夹按类型分流），成功返回 true */
  const renameItem = useCallback(
    async (item: MediaItem, nextName: string): Promise<boolean> => {
      const next = nextName.trim();
      if (!next || next === (item.displayName ?? item.name)) return false;
      setRenameSaving(true);
      try {
        const res = await fetch("/api/admin/media", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            item.isFolder
              ? { action: "rename-folder", from: item.path, to: next }
              : { action: "rename", from: item.path, to: next },
          ),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "重命名失败");
        message.success("已重命名");
        void fetchList(prefix);
        return true;
      } catch (err) {
        message.error(err instanceof Error ? err.message : "重命名失败");
        return false;
      } finally {
        setRenameSaving(false);
      }
    },
    [fetchList, message, prefix],
  );

  const submitRename = useCallback(async () => {
    if (!renaming) return;
    if (await renameItem(renaming, renameValue)) setRenaming(null);
  }, [renameItem, renameValue, renaming]);

  const removeItem = useCallback(
    async (item: MediaItem) => {
      try {
        const res = await fetch("/api/admin/media", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            item.isFolder
              ? { action: "delete-folder", path: item.path }
              : { action: "delete", paths: [item.path] },
          ),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "删除失败");
        message.success(`已删除 ${item.displayName ?? item.name}`);
        void fetchList(prefix);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "删除失败");
      }
    },
    [fetchList, message, prefix],
  );

  /** @description 删除当前选中的文件夹：清空选中态后走通用删除（内部按类型分流） */
  const removeSelectedFolder = useCallback(async () => {
    const item = items.find((x) => x.path === selectedFolderPath);
    if (!item) return;
    setSelectedFolderPath(null);
    await removeItem(item);
  }, [items, removeItem, selectedFolderPath]);

  const selectedFolderItem = items.find((x) => x.path === selectedFolderPath);

  /** @description 右键菜单删除：弹确认框后走通用删除并同步选中态 */
  const confirmRemoveFolder = useCallback(
    (item: MediaItem) => {
      modal.confirm({
        title: "确认删除？",
        content: `将永久删除文件夹 ${item.displayName ?? item.name} 及其全部内容`,
        okText: "删除",
        cancelText: "取消",
        okButtonProps: { danger: true },
        onOk: () => {
          setSelectedFolderPath((prev) => (prev === item.path ? null : prev));
          return removeItem(item);
        },
      });
    },
    [modal, removeItem],
  );

  return (
    <PageLayout>
      <div className="flex flex-col gap-4">
        {/* 标题与操作按钮：放在卡片内容区顶部，随白卡一起渲染 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-base font-medium">媒体管理</span>
            <span className="text-xs text-(--ant-color-text-tertiary)">
              Supabase Storage media 桶的图片 / 视频 / 音频资源，支持文件夹导航
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              icon={<ReloadOutlined />}
              onClick={() => void fetchList(prefix)}
              loading={loading}
            >
              刷新
            </Button>
            {/* 新建文件夹仅根目录开放：禁用态按钮外层包 span 使 Tooltip 可触发 */}
            <Tooltip title={prefix === "" ? "" : "请先返回根目录再创建文件夹"}>
              <span className="inline-flex">
                <Button
                  icon={<FolderAddOutlined />}
                  disabled={prefix !== ""}
                  onClick={openCreateFolder}
                >
                  新建文件夹
                </Button>
              </span>
            </Tooltip>
            {/* 删除文件夹：选中卡片后可用，二次确认防误删 */}
            <Popconfirm
              title="确认删除？"
              description={
                selectedFolderItem
                  ? `将永久删除文件夹 ${
                      selectedFolderItem.displayName ?? selectedFolderItem.name
                    } 及其全部内容`
                  : ""
              }
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => void removeSelectedFolder()}
            >
              <Button
                danger
                icon={<DeleteOutlined />}
                disabled={!selectedFolderItem}
              >
                删除文件夹
              </Button>
            </Popconfirm>
            <Upload
              multiple
              showUploadList={false}
              accept="image/*,video/*,audio/*"
              customRequest={customUpload as never}
            >
              <Button
                type="primary"
                icon={<UploadOutlined />}
                loading={uploading > 0}
              >
                上传媒体
              </Button>
            </Upload>
          </div>
        </div>
        <Breadcrumb
          items={breadcrumbs.map((crumb) => ({
            title: crumb.name,
            onClick: () => {
              setSelectedFolderPath(null);
              setPrefix(crumb.path);
            },
          }))}
        />

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Spin />
          </div>
        ) : items.length === 0 ? (
          <Empty description="此文件夹为空，点击右上角「上传媒体」添加资源" />
        ) : (
          <>
            {/* 瀑布流布局：列数随断点变化（xs 2 → md 3 → xl 4 → xxl 5），间距对齐原 gap-4 */}
            <Masonry
              columns={{ xs: 2, md: 3, xl: 4, xxl: 5 }}
              gutter={16}
              fresh
              items={items.map((item) => ({ key: item.path, data: item }))}
              itemRender={({ data }) =>
                data.isFolder ? (
                  <MediaFolderCard
                    item={data}
                    selected={selectedFolderPath === data.path}
                    onSelect={toggleFolderSelect}
                    onOpenFolder={(path) => {
                      setSelectedFolderPath(null);
                      setPrefix(`${path}/`);
                    }}
                    onDelete={confirmRemoveFolder}
                    onRenameSubmit={renameItem}
                  />
                ) : (
                  <MediaCard
                    item={data}
                    onCopyLink={copyLink}
                    onRename={openRename}
                    onDelete={removeItem}
                  />
                )
              }
            />
          </>
        )}
      </div>

      {/* 视频 / 音频预览弹窗（图片用 antd Image 自带预览） */}
      <Modal
        open={
          preview?.mimetype?.startsWith("video/") === true ||
          preview?.mimetype?.startsWith("audio/") === true
        }
        title={preview?.name}
        footer={null}
        width={720}
        onCancel={() => setPreview(null)}
        destroyOnHidden
      >
        {preview?.mimetype?.startsWith("video/") && (
          <video src={preview.publicUrl} controls className="w-full" />
        )}
        {preview?.mimetype?.startsWith("audio/") && (
          <audio src={preview.publicUrl} controls className="w-full" />
        )}
      </Modal>

      {/* 新建文件夹弹窗（仅根目录开放） */}
      <Modal
        open={creatingFolder}
        title="新建文件夹"
        okText="创建"
        cancelText="取消"
        confirmLoading={folderSaving}
        onOk={() => void submitCreateFolder()}
        onCancel={() => setCreatingFolder(false)}
        destroyOnHidden
      >
        <Input
          value={folderName}
          onChange={(e) => setFolderName(e.target.value)}
          onPressEnter={() => void submitCreateFolder()}
          placeholder="文件夹名称"
        />
        <div className="mt-2 text-xs text-(--ant-color-text-tertiary)">
          支持中文名称；创建后出现在当前列表顶部
        </div>
      </Modal>

      {/* 重命名弹窗 */}
      <Modal
        open={renaming !== null}
        title="重命名"
        okText="保存"
        cancelText="取消"
        confirmLoading={renameSaving}
        onOk={() => void submitRename()}
        onCancel={() => setRenaming(null)}
        destroyOnHidden
      >
        <Input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onPressEnter={() => void submitRename()}
          placeholder="新的名称"
        />
        <div className="mt-2 text-xs text-(--ant-color-text-tertiary)">
          {renaming?.isFolder
            ? "支持中文名称；重命名会连同文件夹内全部内容一起迁移"
            : "展示名称支持中文；保存后存储文件与公开链接会同步更新"}
        </div>
      </Modal>
    </PageLayout>
  );
}
