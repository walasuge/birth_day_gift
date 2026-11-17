import { CONFIG } from './config.js';

// 指向内置在仓库中的 MediaPipe 资源（相对本模块解析，适配 GitHub Pages 子路径）
const VENDOR_URL = new URL('../vendor/mediapipe/', import.meta.url).href;

function distance3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.hypot(dx, dy, dz);
}

/**
 * 手势识别模块：只关心“捏合 → 松开”这一事件。
 * 对外接口：load() / start(video, handlers) / stop() / close()
 */
export class GestureDetector {
  constructor(config) {
    // 使用兜底默认值，避免旧缓存/部分配置缺失导致 0×0 画布等异常
    const c = config || CONFIG.gesture || {};
    this.config = {
      pinchEnterRatio: c.pinchEnterRatio != null ? c.pinchEnterRatio : 0.38,
      pinchExitRatio: c.pinchExitRatio != null ? c.pinchExitRatio : 0.52,
      stableFrames: c.stableFrames != null ? c.stableFrames : 3,
      cooldownMs: c.cooldownMs != null ? c.cooldownMs : 1200,
      delegate: c.delegate || 'CPU',
      processWidth: c.processWidth || 640,
      processHeight: c.processHeight || 480,
      minFrameIntervalMs: c.minFrameIntervalMs != null ? c.minFrameIntervalMs : 33,
    };
    this.landmarker = null;
    this.mediapipe = null;
    this.fileset = null;
    this.delegate = this.config.delegate || 'CPU';
    this.video = null;
    this.rafId = 0;
    this.lastProcessAt = 0;
    this.lastTimestamp = 0;
    this.lastUiUpdate = 0;
    this.state = 'searching'; // searching | pinched | unpinched
    this.pinchFrames = 0;
    this.releaseFrames = 0;
    this.lastTriggerAt = 0;
    this.recovering = false;
    this.detectionErrors = 0;
    this.recoveryAttempts = 0;
    this.webglAvailable = true;
    this.canvas = null;
    this.ctx = null;
    this.onUnpinch = function () {};
    this.onStatus = function () {};
    this.onError = function () {};
    this.tick = this.tick.bind(this);
  }

  async load() {
    if (this.landmarker) return;
    this.mediapipe = await import(VENDOR_URL + 'vision_bundle.mjs');
    this.fileset = await this.mediapipe.FilesetResolver.forVisionTasks(VENDOR_URL + 'wasm');

    // 某些浏览器（如开启隐私防护的 Brave、部分 WebView）会禁用 WebGL。
    // MediaPipe 即使配置 GPU 也会尝试创建 GL 上下文，失败后推理会抛 activeTexture 错误，
    // 因此这里提前探测并强制使用 CPU，避免影响 Safari / 微信 / 手机浏览器等环境。
    this.webglAvailable = this.isWebGLAvailable();
    if (!this.webglAvailable && this.delegate !== 'CPU') {
      console.warn('[gesture] WebGL 不可用，强制使用 CPU 委托。');
    }
    await this.createLandmarker(this.webglAvailable ? this.delegate : 'CPU');
  }

  isWebGLAvailable() {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl && gl.getExtension) gl.getExtension('WEBGL_lose_context') && gl.getExtension('WEBGL_lose_context').loseContext();
      return Boolean(gl);
    } catch (error) {
      return false;
    }
  }

  async createLandmarker(delegate) {
    const options = {
      baseOptions: {
        modelAssetPath: VENDOR_URL + 'models/hand_landmarker.task',
        delegate: delegate,
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };

    try {
      this.landmarker = await this.mediapipe.HandLandmarker.createFromOptions(this.fileset, options);
      this.delegate = delegate;
    } catch (error) {
      if (delegate !== 'CPU') {
        console.warn('[gesture] GPU 初始化失败，回退到 CPU。', error);
        return this.createLandmarker('CPU');
      }
      throw error;
    }
  }

  start(video, handlers) {
    this.stop();
    this.video = video;
    if (handlers) {
      if (handlers.onUnpinch) this.onUnpinch = handlers.onUnpinch;
      if (handlers.onStatus) this.onStatus = handlers.onStatus;
      if (handlers.onError) this.onError = handlers.onError;
    }
    this.resetState();
    this.detectionErrors = 0;
    this.recoveryAttempts = 0;
    this.lastTimestamp = 0;
    this.lastProcessAt = 0;
    this.tick();
  }

  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.resetState();
  }

  close() {
    this.stop();
    if (this.landmarker) this.landmarker.close();
    this.landmarker = null;
    this.mediapipe = null;
    this.fileset = null;
  }

  resetState() {
    this.state = 'searching';
    this.pinchFrames = 0;
    this.releaseFrames = 0;
    this.lastUiUpdate = 0;
  }

  ensureCanvas() {
    if (this.canvas) return;
    const c = document.createElement('canvas');
    c.width = this.config.processWidth;
    c.height = this.config.processHeight;
    this.canvas = c;
    this.ctx = c.getContext('2d', { willReadFrequently: false });
  }

  tick() {
    this.rafId = requestAnimationFrame(this.tick);
    if (this.recovering) return;

    const video = this.video;
    if (!video || !this.landmarker || video.readyState < 2 || !video.videoWidth) return;

    const now = performance.now();
    if (now - this.lastProcessAt < this.config.minFrameIntervalMs) return;
    this.lastProcessAt = now;

    // 注意：MediaStream 的 video.currentTime 在部分浏览器里恒为 0，
    // 因此不能用它判断“是否有新帧”；改为按固定间隔取最新画面。
    this.ensureCanvas();
    this.ctx.drawImage(video, 0, 0, this.canvas.width, this.canvas.height);

    // detectForVideo 要求时间戳严格递增
    const timestamp = Math.max(this.lastTimestamp + 1, Math.round(now));
    this.lastTimestamp = timestamp;

    let result;
    try {
      result = this.landmarker.detectForVideo(this.canvas, timestamp);
    } catch (error) {
      console.error('[gesture] 推理失败', error);
      this.handleDetectionError(error);
      return;
    }

    const landmarks = result && result.landmarks && result.landmarks[0];
    if (!landmarks) {
      this.state = 'searching';
      this.pinchFrames = 0;
      this.releaseFrames = 0;
      this.emitStatus(false, null);
      return;
    }

    const thumb = landmarks[4];
    const index = landmarks[8];
    const wrist = landmarks[0];
    const middleMcp = landmarks[9];
    const handSize = distance3(wrist, middleMcp);
    if (handSize < 1e-4) return;

    // 用手掌尺寸归一化，远近不同也能保持同一阈值
    const ratio = distance3(thumb, index) / handSize;
    this.updateState(ratio, now);
    // onUnpinch 回调可能已经停止识别（首次触发后不再受手势影响）
    if (!this.video) return;

    if (now - this.lastUiUpdate >= 100) {
      this.lastUiUpdate = now;
      this.emitStatus(true, ratio);
    }
  }

  handleDetectionError(error) {
    this.detectionErrors += 1;
    // 首次失败时尝试用 CPU 委托重建，兼容显卡/WebGL 驱动异常或浏览器禁用 WebGL 的环境
    if (this.recoveryAttempts === 0 && this.mediapipe) {
      this.recoveryAttempts += 1;
      this.recovering = true;
      const self = this;
      const old = this.landmarker;
      this.landmarker = null;
      Promise.resolve(old && old.close())
        .then(() => self.createLandmarker('CPU'))
        .then(() => {
          self.recovering = false;
          self.resetState();
          self.lastTimestamp = 0;
          self.onError(new Error('已自动切换到兼容模式（CPU）'));
        })
        .catch((err) => {
          self.recovering = false;
          self.stop();
          self.onError(err);
        });
      return;
    }
    this.stop();
    this.onError(error);
  }

  updateState(ratio, now) {
    const c = this.config;
    if (ratio <= c.pinchEnterRatio) {
      this.pinchFrames += 1;
      this.releaseFrames = 0;
      if (this.state !== 'pinched' && this.pinchFrames >= c.stableFrames) {
        this.state = 'pinched';
      }
    } else if (ratio >= c.pinchExitRatio) {
      this.releaseFrames += 1;
      this.pinchFrames = 0;
      const cooledDown = now - this.lastTriggerAt >= c.cooldownMs;
      if (this.state === 'pinched' && this.releaseFrames >= c.stableFrames && cooledDown) {
        this.state = 'unpinched';
        this.releaseFrames = 0;
        this.lastTriggerAt = now;
        this.onUnpinch();
      }
    } else {
      // 迟滞区间：保持当前状态，但不累计帧数
      this.pinchFrames = 0;
      this.releaseFrames = 0;
    }
  }

  emitStatus(handDetected, ratio) {
    if (CONFIG.debug && handDetected) {
      console.debug('[gesture] ratio=', ratio.toFixed(3), 'state=', this.state);
    }
    this.onStatus({ handDetected: handDetected, ratio: ratio, state: this.state });
  }
}
