import { CONFIG } from './config.js';

const ERROR_HINTS = {
  NotAllowedError: '摄像头权限被拒绝。请在浏览器设置中允许本站使用摄像头后重试。',
  PermissionDeniedError: '摄像头权限被拒绝。请在浏览器设置中允许本站使用摄像头后重试。',
  NotFoundError: '未找到可用的摄像头设备。',
  DevicesNotFoundError: '未找到可用的摄像头设备。',
  NotReadableError: '摄像头可能正被其他应用占用，请关闭后重试。',
  TrackStartError: '摄像头可能正被其他应用占用，请关闭后重试。',
  OverconstrainedError: '摄像头不支持当前分辨率设置，请降低 config.js 中的宽高后重试。',
  SecurityError: '当前环境不是安全上下文，摄像头不可用。请使用 localhost 或 HTTPS 打开。',
};

/** 负责摄像头权限、视频流与预览的生命周期，与手势/动画逻辑解耦。 */
export class Camera {
  constructor(videoElement, previewElement) {
    this.video = videoElement;
    this.preview = previewElement;
    this.stream = null;
  }

  get ready() {
    return Boolean(this.stream) && this.video.readyState >= 2 && this.video.videoWidth > 0;
  }

  async start() {
    this.stop();

    if (!window.isSecureContext) {
      throw new Error('当前页面不是安全上下文。摄像头需要 localhost 或 HTTPS。');
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('当前浏览器不支持摄像头访问，请使用最新版 Safari / 微信 / Chrome。');
    }

    const constraints = {
      audio: false,
      video: {
        facingMode: { ideal: CONFIG.camera.facingMode },
        width: { ideal: CONFIG.camera.width },
        height: { ideal: CONFIG.camera.height },
        frameRate: { ideal: CONFIG.camera.frameRate, max: CONFIG.camera.frameRate },
      },
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.stream = stream;
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('webkit-playsinline', '');

    try {
      await this.video.play();
    } catch (error) {
      // 个别 WebView 需要等元数据加载后才允许 play()
      await new Promise((resolve) => setTimeout(resolve, 200));
      await this.video.play().catch(() => {});
    }

    // 预览窗的显示与否由 main.js 的 T 键调试开关统一控制，这里不改动 hidden 状态
    return stream;
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    if (this.preview) this.preview.hidden = true;
  }

  static describeError(error) {
    return ERROR_HINTS[error && error.name] || `无法开启摄像头：${(error && error.message) || error}`;
  }
}
