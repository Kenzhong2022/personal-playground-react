import { useState } from "react";
import { DeleteOutlined, EditOutlined, FolderFilled } from "@ant-design/icons";
import { Dropdown, Input } from "antd";
import type { MenuProps } from "antd";
import type { MediaItem } from "./MediaCard";

/**
 * @description 后台媒体管理的文件夹卡片：经典黄色文件夹大图标作封面，名称常显；
 *   单击切换选中态（选中后边框高亮，页面工具栏的删除按钮随之可用），双击进入该层目录；
 *   右键菜单提供重命名（名称就地变输入框，Enter 提交）与删除（页面侧二次确认）
 */

interface MediaFolderCardProps {
  item: MediaItem;
  /** @description 当前卡片是否处于选中态 */
  selected: boolean;
  /** @description 单击切换选中态 */
  onSelect: (item: MediaItem) => void;
  /** @description 双击进入该层目录 */
  onOpenFolder: (path: string) => void;
  /** @description 右键菜单删除（页面侧负责二次确认与请求） */
  onDelete: (item: MediaItem) => void;
  /** @description 就地重命名提交：成功返回 true（页面负责请求与列表刷新） */
  onRenameSubmit: (item: MediaItem, nextName: string) => Promise<boolean>;
}

export default function MediaFolderCard({
  item,
  selected,
  onSelect,
  onOpenFolder,
  onDelete,
  onRenameSubmit,
}: MediaFolderCardProps) {
  // 就地重命名状态：右键菜单「重命名」把名称区切换为输入框
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [renameLoading, setRenameLoading] = useState(false);

  const menuItems: MenuProps["items"] = [
    { key: "rename", icon: <EditOutlined />, label: "重命名" },
    { key: "delete", icon: <DeleteOutlined />, danger: true, label: "删除" },
  ];

  const handleMenuClick: MenuProps["onClick"] = ({ key, domEvent }) => {
    domEvent.stopPropagation();
    if (key === "rename") {
      setEditValue(item.displayName ?? item.name);
      setEditing(true);
    } else if (key === "delete") {
      onDelete(item);
    }
  };

  /** @description Enter 提交就地重命名；成功收起输入框，失败保留便于修正 */
  const submitEdit = async () => {
    if (renameLoading) return;
    setRenameLoading(true);
    const ok = await onRenameSubmit(item, editValue);
    setRenameLoading(false);
    if (ok) setEditing(false);
  };

  return (
    <Dropdown
      menu={{ items: menuItems, onClick: handleMenuClick }}
      trigger={["contextMenu"]}
    >
      <div
        className={`relative cursor-pointer overflow-hidden rounded-(--ant-border-radius-lg) border bg-(--ant-color-bg-container) transition-[background-color,border-color] duration-200 hover:bg-(--ant-color-fill-tertiary) ${
          selected
            ? "border-(--ant-color-primary)"
            : "border-(--ant-color-border-secondary)"
        }`}
        onClick={() => {
          if (!editing) onSelect(item);
        }}
        onDoubleClick={() => {
          if (!editing) onOpenFolder(item.path);
        }}
      >
        <FolderFilled
          style={{
            fontSize: 250,
            color: "var(--ant-color-warning)",
          }}
        />
        {/* 名称区：编辑态为输入框（阻断冒泡避免触发选中 / 进入），常显态为名称 */}
        <div className="flex flex-col gap-1 px-4 py-3">
          {editing ? (
            <Input
              size="small"
              autoFocus
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onPressEnter={() => void submitEdit()}
              onKeyDown={(e) => {
                if (e.key === "Escape") setEditing(false);
              }}
              onBlur={() => setEditing(false)}
              disabled={renameLoading}
              placeholder="新的名称"
            />
          ) : (
            <span
              className="truncate text-sm font-normal text-(--ant-color-text-heading)"
              title={item.displayName ?? item.name}
            >
              {item.displayName ?? item.name}
            </span>
          )}
          <span className="text-xs text-(--ant-color-text-tertiary)">
            文件夹
          </span>
        </div>
      </div>
    </Dropdown>
  );
}
