"use client";

import { useCallback, useEffect, useState } from "react";
import {
  App as AntApp,
  Button,
  Form,
  Image as AntImage,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  type TableColumnsType,
} from "antd";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import PageLayout from "@/components/PageLayout";

/**
 * @description 后台帖子管理：小红书帖子增删改查（数据走 /api/admin/xhs-posts，
 *   Next 转发 Python 服务端操作 xhs_posts 表）。作者昵称 / 头像由管理员自由填写
 *   （单管理员模式），点赞数为纯展示数字，删除为软删除
 */

type XhsPost = {
  id: string | number;
  title: string;
  cover_url: string;
  author_nickname: string;
  author_avatar_url: string | null;
  like_count: number;
  created_at: string;
};

/** @description 新建 / 编辑弹窗的表单值（content / images 等选填字段可缺省） */
type XhsPostFormValues = {
  title: string;
  cover_url: string;
  content?: string;
  images?: string[];
  author_nickname: string;
  author_avatar_url?: string;
  like_count?: number;
};

const PAGE_SIZE = 10;

export default function AdminXhsPostsPage() {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const [items, setItems] = useState<XhsPost[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  // 弹窗状态：editing 为 null 表示新建
  const [editing, setEditing] = useState<XhsPost | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  /** @description 统一错误提取：转发层错误结构为 { error: string } */
  const request = useCallback(async (url: string, init?: RequestInit) => {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...init,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error((body as { error?: string } | null)?.error ?? "请求失败");
    }
    return body;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = (await request(
        `/api/admin/xhs-posts?offset=${(page - 1) * PAGE_SIZE}&limit=${PAGE_SIZE}`,
      )) as { items: XhsPost[]; total: number };
      setItems(body.items);
      setTotal(body.total);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "加载帖子列表失败");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [page, request, message]);

  useEffect(() => {
    // 首次与翻页时同步拉取列表；loading 置位是外部数据同步的一部分
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  /** @description 打开新建 / 编辑弹窗 */
  const openModal = useCallback((post: XhsPost | null) => {
    setEditing(post);
    setModalOpen(true);
  }, []);

  // 弹窗打开后（Form 已挂载）再回填 / 清空表单，避免 useForm 未连接告警
  useEffect(() => {
    if (!modalOpen) return;
    if (editing) {
      form.setFieldsValue({
        title: editing.title,
        cover_url: editing.cover_url,
        author_nickname: editing.author_nickname,
        like_count: editing.like_count,
      });
    } else {
      form.resetFields();
    }
  }, [modalOpen, editing, form]);

  /** @description 提交新建 / 编辑（选填字段为空时不上送） */
  const submit = useCallback(async () => {
    let values: XhsPostFormValues;
    try {
      values = await form.validateFields();
    } catch {
      // 校验失败：Form.Item 已展示错误提示
      return;
    }
    setSaving(true);
    try {
      const body = {
        title: values.title,
        cover_url: values.cover_url,
        author_nickname: values.author_nickname,
        like_count: values.like_count ?? 0,
        ...(values.content ? { content: values.content } : {}),
        ...(values.images?.length ? { images: values.images } : {}),
        ...(values.author_avatar_url
          ? { author_avatar_url: values.author_avatar_url }
          : {}),
      };
      await request(
        editing
          ? `/api/admin/xhs-posts/${editing.id}`
          : "/api/admin/xhs-posts",
        { method: editing ? "PUT" : "POST", body: JSON.stringify(body) },
      );
      message.success(editing ? "已保存帖子" : "已创建帖子");
      setModalOpen(false);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }, [editing, form, load, message, request]);

  /** @description 软删除后刷新列表 */
  const remove = useCallback(
    async (post: XhsPost) => {
      try {
        await request(`/api/admin/xhs-posts/${post.id}`, { method: "DELETE" });
        message.success("已删除帖子");
        void load();
      } catch (err) {
        message.error(err instanceof Error ? err.message : "删除失败");
      }
    },
    [load, message, request],
  );

  const columns: TableColumnsType<XhsPost> = [
    {
      title: "封面",
      dataIndex: "cover_url",
      width: 112,
      render: (_, record) => (
        <AntImage
          src={record.cover_url}
          alt={record.title}
          width={80}
          height={60}
          preview={false}
          className="object-contain"
          style={{ background: "var(--ant-color-fill-tertiary)" }}
        />
      ),
    },
    {
      title: "标题",
      dataIndex: "title",
      width: 240,
      ellipsis: true,
    },
    {
      title: "作者昵称",
      dataIndex: "author_nickname",
      width: 140,
      ellipsis: true,
    },
    {
      title: "点赞数",
      dataIndex: "like_count",
      width: 80,
    },
    {
      title: "发布时间",
      dataIndex: "created_at",
      width: 150,
      render: (_, record) =>
        dayjs(record.created_at).format("YYYY-MM-DD HH:mm"),
    },
    {
      title: "操作",
      key: "action",
      width: 110,
      render: (_, record) => (
        <Space size={4} wrap={false}>
          <Button type="link" size="small" onClick={() => openModal(record)}>
            编辑
          </Button>
          <Popconfirm
            title="确认删除该帖子？"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => void remove(record)}
          >
            <Button type="link" size="small" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <PageLayout>
      <div className="flex flex-col gap-4">
        {/* 标题与操作按钮：放在卡片内容区顶部，随白卡一起渲染 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-base font-medium">帖子管理</span>
            <span className="text-xs text-(--ant-color-text-tertiary)">
              小红书帖子维护；封面 / 头像可从媒体管理复制公开链接
            </span>
          </div>
          <Space>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => void load()}
            >
              刷新
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => openModal(null)}
            >
              新建帖子
            </Button>
          </Space>
        </div>

        {/* 服务端分页：total + offset/limit，翻页重新请求 */}
        <Table<XhsPost>
          rowKey={(record) => String(record.id)}
          dataSource={items}
          loading={loading}
          columns={columns}
          tableLayout="fixed"
          scroll={{ x: "max-content" }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            showTotal: (count) => `共 ${count} 条`,
            onChange: (next) => setPage(next),
          }}
        />
      </div>

      {/* 新建 / 编辑弹窗：共用一套表单 */}
      <Modal
        title={editing ? "编辑帖子" : "新建帖子"}
        open={modalOpen}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void submit()}
        onCancel={() => setModalOpen(false)}
        destroyOnHidden
        styles={{ body: { maxHeight: "70vh", overflow: "auto" } }}
      >
        <Form form={form} layout="vertical" initialValues={{ like_count: 0 }}>
          <Form.Item
            name="title"
            label="标题"
            rules={[
              { required: true, message: "请输入标题" },
              { max: 64, message: "标题最多 64 字" },
            ]}
          >
            <Input placeholder="帖子标题" />
          </Form.Item>
          <Form.Item
            name="cover_url"
            label="封面 URL"
            required
            rules={[{ required: true, message: "请输入封面 URL" }]}
            extra="可从媒体管理复制公开链接"
          >
            <Input placeholder="https://…" />
          </Form.Item>
          <Form.Item name="content" label="正文">
            <Input.TextArea rows={4} placeholder="帖子正文（选填）" />
          </Form.Item>
          <Form.Item name="images" label="正文图片 URL 列表">
            <Select
              mode="tags"
              open={false}
              tokenSeparators={[","]}
              placeholder="输入图片 URL 后回车（选填）"
            />
          </Form.Item>
          <Form.Item
            name="author_nickname"
            label="作者昵称"
            rules={[
              { required: true, message: "请输入作者昵称" },
              { max: 50, message: "昵称最多 50 字" },
            ]}
          >
            <Input placeholder="作者昵称" />
          </Form.Item>
          <Form.Item name="author_avatar_url" label="头像 URL">
            <Input placeholder="https://…（选填）" />
          </Form.Item>
          <Form.Item name="like_count" label="点赞数">
            <InputNumber min={0} precision={0} style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>
    </PageLayout>
  );
}
