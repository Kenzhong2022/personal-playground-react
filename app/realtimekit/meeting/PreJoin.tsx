"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  App as AntApp,
  Button,
  Card,
  Dropdown,
  Input,
  Slider,
  Space,
  type MenuProps,
} from "antd";
import {
  AudioMutedOutlined,
  AudioOutlined,
  CaretDownOutlined,
  SoundOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { useRealtimeKitMeeting } from "@cloudflare/realtimekit-react";
import { formatRoomCode } from "@/lib/room-code";
import DisabledIcon from "@/components/DisabledIcon";
import UnderlineInput from "@/components/UnderlineInput";

/**
 * @description 进入前面板：自绘设备预览（摄像头画面 / 麦克风与摄像头开关（尾部
 *              内联设备下拉）/ 扬声器设备与音量滑条 / 昵称），
 *              房主可在此修改会议名称；媒体与改名等自身业务内聚在组件里，
 *              「进入 / 取消 / 改名成功」通过回调上抛给编排层（MeetingRoom）
 */
export default function PreJoin({
  roomCode,
  roomName,
  isHost,
  speakerVolume,
  onSpeakerVolumeChange,
  onEnter,
  onRename,
  onCancel,
}: {
  roomCode: string | null;
  roomName: string;
  isHost: boolean;
  /** @description 扬声器音量（0-100），由编排层持有，进入通话后继续生效 */
  speakerVolume: number;
  /** @description 音量滑条拖动回调 */
  onSpeakerVolumeChange: (volume: number) => void;
  /** @description meeting.join() 成功后通知编排层切到通话界面 */
  onEnter: () => void;
  /** @description 房主改名成功后通知编排层同步（分享文案 / 通话顶栏） */
  onRename: (name: string) => void;
  /** @description 取消预览：释放预览轨道由组件完成，回入口由编排层处理 */
  onCancel: () => void;
}) {
  const { meeting } = useRealtimeKitMeeting();
  /**
   * @description 本地用户信息：包含视频 / 麦克风状态、昵称、设备列表等
   */
  const self = meeting.self;
  const { message } = AntApp.useApp();
  const [videoEnabled, setVideoEnabled] = useState(self.videoEnabled);
  const [audioEnabled, setAudioEnabled] = useState(self.audioEnabled);
  const [displayName, setDisplayName] = useState(self.name ?? "");
  const [devices, setDevices] = useState<{
    audio: MediaDeviceInfo[];
    video: MediaDeviceInfo[];
    speaker: MediaDeviceInfo[];
  }>({ audio: [], video: [], speaker: [] });
  const [current, setCurrent] = useState<
    Partial<{
      audio: MediaDeviceInfo;
      video: MediaDeviceInfo;
      speaker: MediaDeviceInfo;
    }>
  >({});
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  // 会议名称草稿：编辑过程仅本地可见，点「进入」时一次性提交，非房主只读
  const [roomNameDraft, setRoomNameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // RealtimeKit 的 enableVideo / enableAudio 不允许并发重入（在途再调会抛
  // ERR1100）：Strict Mode 双挂载与快速连点都会触发，这里按媒体类型记录
  // 在途调用去重
  const mediaOpRef = useRef<{
    video?: Promise<unknown>;
    audio?: Promise<unknown>;
  }>({});
  /**
   * @description 运行媒体操作：视频 / 麦克风开关
   * @param mediaType 媒体类型（video / audio，对应登记表的一格）
   * @param op 操作函数（如 enableVideo / enableAudio）
   * @param onError 失败回调（如展示错误提示）
   */
  const runMediaOp = useCallback(
    (
      mediaType: "video" | "audio",
      op: () => Promise<unknown>,
      onError?: () => void,
    ) => {
      if (mediaOpRef.current[mediaType]) return;
      mediaOpRef.current[mediaType] = op()
        .catch(() => onError?.())
        .finally(() => {
          mediaOpRef.current[mediaType] = undefined;
        });
    },
    [],
  );
  // 预设决定加入后能否改昵称
  const canEditName = self.permissions.canEditDisplayName !== false;

  // 注册预览画面并订阅媒体状态；确保进面板时摄像头 / 麦克风处于开启状态
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    self.registerVideoElement(el, true);
    if (!self.videoEnabled) runMediaOp("video", () => self.enableVideo());
    if (!self.audioEnabled) runMediaOp("audio", () => self.enableAudio());

    let mounted = true;
    const refreshDevices = async () => {
      try {
        const [audio, video, speaker] = await Promise.all([
          self.getAudioDevices(),
          self.getVideoDevices(),
          self.getSpeakerDevices(),
        ]);
        if (!mounted) return;
        setDevices({ audio, video, speaker });
        setCurrent(self.getCurrentDevices());
      } catch {
        // 媒体尚未就绪时忽略，等 deviceUpdate 再刷新
      }
    };
    void refreshDevices();

    const onVideoUpdate = (payload: { videoEnabled: boolean }) =>
      setVideoEnabled(payload.videoEnabled);
    const onAudioUpdate = (payload: { audioEnabled: boolean }) =>
      setAudioEnabled(payload.audioEnabled);
    const onDeviceUpdate = () => {
      setCurrent(self.getCurrentDevices());
      void refreshDevices();
    };
    self.addListener("videoUpdate", onVideoUpdate);
    self.addListener("audioUpdate", onAudioUpdate);
    self.addListener("deviceUpdate", onDeviceUpdate);
    return () => {
      mounted = false;
      self.removeListener("videoUpdate", onVideoUpdate);
      self.removeListener("audioUpdate", onAudioUpdate);
      self.removeListener("deviceUpdate", onDeviceUpdate);
      self.deregisterVideoElement(el, true);
    };
  }, [self, runMediaOp]);

  /*
   * 房主提交会议名称：编辑阶段不调接口，「进入」时统一调用一次；
   * 未修改 / 清空则跳过。成功上抛编排层（分享文案 / 通话顶栏），
   * 失败返回 false，由 enterMeeting 展示错误并阻断进入
   */
  const saveRoomName = useCallback(async (): Promise<boolean> => {
    const next = roomNameDraft.trim().slice(0, 40);
    if (!isHost || !next || next === roomName || !roomCode) return true;
    setRenaming(true);
    try {
      const res = await fetch(`/api/realtime/rooms/${roomCode}/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: next }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "修改会议名称失败");
      onRename(next);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改会议名称失败");
      return false;
    } finally {
      setRenaming(false);
    }
  }, [isHost, onRename, roomCode, roomName, roomNameDraft]);

  // 确认进入：昵称与会议名称各提交一次，加入成功后由编排层切到通话界面
  const enterMeeting = useCallback(async () => {
    setJoining(true);
    setError("");
    try {
      if (canEditName && displayName.trim()) self.setName(displayName.trim());
      // 会议名称在进入前提交，失败则不进入、在错误区展示原因
      const renamed = await saveRoomName();
      if (!renamed) {
        setJoining(false);
        return;
      }
      await meeting.join();
      onEnter();
    } catch (err) {
      setError(err instanceof Error ? err.message : "进入通话失败");
      setJoining(false);
    }
  }, [canEditName, displayName, meeting, onEnter, saveRoomName, self]);

  const toggleVideo = useCallback(() => {
    runMediaOp(
      "video",
      () => (videoEnabled ? self.disableVideo() : self.enableVideo()),
      () => message.error("摄像头操作失败，请检查浏览器权限"),
    );
  }, [message, runMediaOp, self, videoEnabled]);

  const toggleAudio = useCallback(() => {
    runMediaOp(
      "audio",
      () => (audioEnabled ? self.disableAudio() : self.enableAudio()),
      () => message.error("麦克风操作失败，请检查浏览器权限"),
    );
  }, [message, runMediaOp, self, audioEnabled]);

  const switchDevice = useCallback(
    async (deviceId?: string) => {
      const device = [
        ...devices.audio,
        ...devices.video,
        ...devices.speaker,
      ].find((item) => item.deviceId === deviceId);
      if (!device) return;
      try {
        await self.setDevice(device);
      } catch {
        message.error("切换设备失败");
      }
    },
    [devices, message, self],
  );

  /** @description 设备列表转下拉菜单项：无 label（未授权时）按序号兜底命名 */
  const deviceMenuItems = (list: MediaDeviceInfo[], typeLabel: string) =>
    list.map((device, index) => ({
      key: device.deviceId,
      label: device.label || `${typeLabel} ${index + 1}`,
    }));

  /** @description 拼装设备下拉菜单：当前设备高亮，点击即切换 */
  const deviceMenu = (
    list: MediaDeviceInfo[],
    typeLabel: string,
    currentId?: string,
  ): MenuProps => ({
    items: deviceMenuItems(list, typeLabel),
    selectable: true,
    selectedKeys: currentId ? [currentId] : [],
    onClick: ({ key }) => void switchDevice(key),
  });

  return (
    <Card className="layout-fill-card">
      <div className="flex flex-row items-center justify-center gap-4">
        {/* 左侧：摄像头预览 + 开关 + 设备选择 */}
        <div className="flex-2 flex flex-col gap-3">
          {/* 摄像头预览 */}
          <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="h-full w-full object-cover p-2"
            />
            {!videoEnabled && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-(--ant-color-text-tertiary)">
                <VideoCameraOutlined style={{ fontSize: 28 }} />
                <span className="text-xs">摄像头未开启</span>
              </div>
            )}
          </div>

          {/* 麦克风 / 摄像头开关：主体切换开关，尾部下拉点开列出设备 */}
          <div className="flex gap-2">
            <Space.Compact className="flex-1">
              <Button
                className="flex-1"
                icon={
                  audioEnabled ? (
                    <AudioOutlined />
                  ) : (
                    /* AudioMutedOutlined 自带斜线，只需标红 */
                    <span style={{ color: "#ef4444" }}>
                      <AudioMutedOutlined />
                    </span>
                  )
                }
                onClick={toggleAudio}
              >
                {audioEnabled ? "关闭麦克风" : "开启麦克风"}
              </Button>
              <Dropdown
                trigger={["click"]}
                disabled={!devices.audio.length}
                menu={deviceMenu(
                  devices.audio,
                  "麦克风",
                  current.audio?.deviceId,
                )}
              >
                <Button icon={<CaretDownOutlined />} />
              </Dropdown>
            </Space.Compact>
            <Space.Compact className="flex-1">
              <Button
                className="flex-1"
                icon={
                  videoEnabled ? (
                    <VideoCameraOutlined />
                  ) : (
                    <DisabledIcon>
                      <VideoCameraOutlined />
                    </DisabledIcon>
                  )
                }
                onClick={toggleVideo}
              >
                {videoEnabled ? "关闭摄像头" : "开启摄像头"}
              </Button>
              <Dropdown
                trigger={["click"]}
                disabled={!devices.video.length}
                menu={deviceMenu(
                  devices.video,
                  "摄像头",
                  current.video?.deviceId,
                )}
              >
                <Button icon={<CaretDownOutlined />} />
              </Dropdown>
            </Space.Compact>
          </div>

          {/* 扬声器：下拉选设备 + 音量滑条（作用于会议混流播放，进入通话后生效） */}
          <div className="flex items-center gap-2">
            <Dropdown
              trigger={["click"]}
              disabled={!devices.speaker.length}
              menu={deviceMenu(
                devices.speaker,
                "扬声器",
                current.speaker?.deviceId,
              )}
            >
              <Button icon={<SoundOutlined />} title="扬声器设备" />
            </Dropdown>
            <Slider
              className="flex-1"
              min={0}
              max={100}
              value={speakerVolume}
              onChange={onSpeakerVolumeChange}
              tooltip={{ formatter: (v) => `${v ?? 0}%` }}
            />
            <span className="w-10 shrink-0 text-right text-xs text-(--ant-color-text-secondary)">
              {speakerVolume}%
            </span>
          </div>
        </div>

        {/* 右侧：会议信息 + 昵称 + 进入按钮 */}
        <div className="flex-1 flex flex-col justify-center gap-4">
          <div>
            {/* 会议名称：点击即改，进入会议时统一提交；空时占位显示默认会议名称 */}
            <UnderlineInput
              disabled={!isHost || renaming}
              maxLength={40}
              value={roomNameDraft}
              placeholder={roomName || "视频通话"}
              onChange={(e) => setRoomNameDraft(e.target.value)}
              onPressEnter={(e) => e.currentTarget.blur()}
            />
            <div className="mt-1 text-xs text-(--ant-color-text-secondary)">
              会议号：
              <code>{roomCode ? formatRoomCode(roomCode) : ""}</code>
            </div>
            {isHost && (
              <div className="mt-1 text-xs text-(--ant-color-text-tertiary)">
                点击名称可修改，进入会议时提交；清空则保持默认名称
              </div>
            )}
          </div>
          <div>
            <div className="mb-1 text-xs text-(--ant-color-text-secondary)">
              参会昵称
            </div>
            <Input
              spellCheck={false}
              autoFocus
              value={displayName}
              disabled={!canEditName}
              placeholder="你的昵称"
              onChange={(e) => setDisplayName(e.target.value)}
              onPressEnter={() => void enterMeeting()}
            />
          </div>
          <Button
            type="primary"
            size="large"
            block
            loading={joining}
            onClick={() => void enterMeeting()}
          >
            进入
          </Button>
          {error && (
            <div className="text-xs text-(--ant-color-error)">{error}</div>
          )}
          <Button type="default" block onClick={onCancel}>
            取消
          </Button>
        </div>
      </div>
    </Card>
  );
}
