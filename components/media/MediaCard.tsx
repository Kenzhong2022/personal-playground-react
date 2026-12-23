import dayjs from "dayjs";
import {
  ArrowsAltOutlined,
  DeleteOutlined,
  EditOutlined,
  FileImageOutlined,
  LinkOutlined,
  SoundOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { Image as AntImage, Popconfirm, Tooltip } from "antd";

/**
 * @description 后台媒体管理的文件卡片：封面（图片缩略图 / 视频 / 音频图标）、
 *   悬浮信息与操作栏（复制公开链接 / 重命名 / 删除），样式用 div 复刻 antd Card
 *   （取值均来自 antd 主题 CSS 变量）；文件夹卡片见 MediaFolderCard
 */

export type MediaItem = {
  name: string;
  /** @description 展示名：中文名上传时 key 为编码形式，服务端解码还原后的原始名称 */
  displayName?: string;
  path: string;
  isFolder: boolean;
  size?: number;
  mimetype?: string;
  updatedAt?: string | null;
  publicUrl?: string;
};

function formatSize(bytes?: number): string {
  if (!bytes && bytes !== 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function mediaIcon(mimetype?: string) {
  if (mimetype?.startsWith("image/")) return <FileImageOutlined />;
  if (mimetype?.startsWith("video/")) return <VideoCameraOutlined />;
  if (mimetype?.startsWith("audio/")) return <SoundOutlined />;
  return <FileImageOutlined />;
}

/** @description 操作栏单元格：等宽居中 + 浅色竖向分隔线，悬停变主色（压在深色遮罩带上用浅色图标） */
const actionCellClass =
  "my-2 flex flex-1 justify-center border-r border-(--ant-color-text-light-solid)/25 text-sm text-(--ant-color-text-light-solid) transition-colors duration-200 hover:text-(--ant-color-primary) last:border-r-0";

interface MediaCardProps {
  item: MediaItem;
  onCopyLink: (item: MediaItem) => void;
  onRename: (item: MediaItem) => void;
  onDelete: (item: MediaItem) => void;
}

export default function MediaCard({
  item,
  onCopyLink,
  onRename,
  onDelete,
}: MediaCardProps) {
  const isImage =
    item.mimetype?.startsWith("image/") === true && Boolean(item.publicUrl);
  return (
    <div className="group relative overflow-hidden rounded-(--ant-border-radius-lg) border border-(--ant-color-border-secondary) bg-(--ant-color-bg-container) transition-[box-shadow,border-color] duration-200 hover:border-transparent hover:shadow-[var(--ant-box-shadow-card)]">
      {/* 封面区：图片按原比例随列宽缩放（完整展示，不裁剪不扭曲）；视频 / 音频用固定 3:4 图标位 */}
      <div
        className={`overflow-hidden ${
          isImage ? "" : "flex aspect-3/4 items-center justify-center"
        }`}
        style={{ background: "var(--ant-color-fill-tertiary)" }}
      >
        {isImage ? (
          <AntImage
            src={item.publicUrl}
            alt={item.displayName ?? item.name}
            /* 宽度撑满列宽，高度按原图比例自适应；高度变化由 Masonry fresh 实测重排 */
            className="h-auto w-full"
            styles={{ root: { width: "100%", display: "block" } }}
            preview={{
              mask: { blur: true },
              /* 遮罩整层透明不遮挡图片，仅右上角放放大图标（点击图标与点击图片均打开预览） */
              cover: (
                <div className="relative h-full w-full">
                  <span className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-(--ant-border-radius-sm) bg-(--ant-color-bg-mask) text-sm text-(--ant-color-text-light-solid) transition-colors duration-200 hover:text-(--ant-color-primary)">
                    <ArrowsAltOutlined />
                  </span>
                </div>
              ),
            }}
          />
        ) : (
          <span
            style={{
              fontSize: 40,
              color: "var(--ant-color-text-quaternary)",
            }}
          >
            {mediaIcon(item.mimetype)}
          </span>
        )}
      </div>
      {/* 悬浮信息层：默认藏在封面下方（被卡片 overflow-hidden 裁掉），hover 平滑滑上封面；
          遮罩渐变保证文字可读（遮罩色取 antd 弹窗 mask token） */}
      <div className="absolute left-0 right-0 translate-y-0 transition-transform duration-200 ease-out group-hover:-translate-y-full bg-linear-to-b from-(--ant-color-bg-mask) to-transparent">
        {/* 信息区：展示名（中文名还原）+ 大小 / 更新时间（深色遮罩上用浅色文字） */}
        <div className="flex flex-col gap-2 px-4 py-3">
          <span
            className="truncate text-sm font-normal text-(--ant-color-text-light-solid)"
            title={item.displayName ?? item.name}
          >
            {item.displayName ?? item.name}
          </span>
          <span className="text-(--ant-color-text-light-solid) text-xs opacity-75">
            {`${formatSize(item.size)} · ${
              item.updatedAt
                ? dayjs(item.updatedAt).format("YYYY-MM-DD HH:mm")
                : "—"
            }`}
          </span>
        </div>
        {/* 操作栏：链接 / 重命名 / 删除；自带深色遮罩带保证图标可读 */}
        <div className="flex border-t border-(--ant-color-text-light-solid)/25 bg-(--ant-color-bg-mask)">
          <Tooltip title="复制公开链接">
            <div className={actionCellClass}>
              <LinkOutlined onClick={() => onCopyLink(item)} />
            </div>
          </Tooltip>
          <Tooltip title="重命名">
            <div className={actionCellClass}>
              <EditOutlined onClick={() => onRename(item)} />
            </div>
          </Tooltip>
          <div className={actionCellClass}>
            <Popconfirm
              title="确认删除？"
              description={`将永久删除 ${item.displayName ?? item.name}`}
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => onDelete(item)}
            >
              <DeleteOutlined />
            </Popconfirm>
          </div>
        </div>
      </div>
    </div>
  );
}
