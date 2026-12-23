import { HeartOutlined } from "@ant-design/icons";
import { Avatar, Card } from "antd";

/**
 * @description 小红书笔记卡片：封面（原比例）+ 两行标题 + 作者与点赞数，
 *   用于两列瀑布流；颜色取自 antd 主题 CSS 变量
 */

export type XhsNote = {
  id: string;
  title: string;
  /** @description 封面图地址（占位数据使用 picsum 随机图） */
  cover: string;
  author: string;
  likes: number;
};

export default function XhsNoteCard({ note }: { note: XhsNote }) {
  return (
    <Card
      hoverable
      size="small"
      className="overflow-hidden"
      styles={{ body: { padding: "8px 10px" } }}
      cover={
        <img
          src={note.cover}
          alt={note.title}
          loading="lazy"
          className="w-full object-cover"
        />
      }
    >
      <div className="flex flex-col gap-1.5">
        <span className="line-clamp-2 text-xs text-(--ant-color-text-heading)">
          {note.title}
        </span>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Avatar size={16}>{note.author.slice(0, 1)}</Avatar>
            <span className="text-[10px] text-(--ant-color-text-tertiary)">
              {note.author}
            </span>
          </div>
          <span className="flex items-center gap-0.5 text-[10px] text-(--ant-color-text-tertiary)">
            <HeartOutlined />
            {note.likes}
          </span>
        </div>
      </div>
    </Card>
  );
}
