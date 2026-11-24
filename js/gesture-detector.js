import { CONFIG } from './config.js';

// 指向内置在仓库中的 MediaPipe 资源（相对本模块解析，适配 GitHub Pages 子路径）
const VENDOR_URL = new URL('../vendor/mediapipe/', import.meta.url).href;

function distance3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.hypot(dx, dy, dz);
}

function sub3(a, b) {
  return {
    x: a.x - b.x,
    y: a.y - b.y,
    z: (a.z || 0) - (b.z || 0),
  };
}

function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function unit(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1e-4;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function maxPairDistance(points) {
  let max = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      max = Math.max(max, distance3(points[i], points[j]));
    }
  }
  return max;
}

/**
 * 手势识别模块，支持两个阶段：
 *   pinch —— 捏合后松开（onUnpinch）
 *   tube  —— 单手筒状：食指与拇指捏合，其余三指伸直并拢，保持 3 秒（onTube）
 *            作为“对着屏幕吹气”的代理手势
 * 对外接口：load() / start(video, handlers) / setMode() / stop() / close()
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
      tubeHoldMs: c.tubeHoldMs || 3000,
      tubePinchRatio: c.tubePinchRatio || 0.4,
      fingerExtendRatio: c.fingerExtendRatio || 1.2,
      tubeParallelMin: c.tubeParallelMin || 0.8,
      tubeBundleMax: c.tubeBundleMax || 1.5,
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
    this.mode = 'pinch';
    this.rafId = 0;
    this.lastProcessAt = 0;
    this.lastTimestamp = 0;
    this.lastUiUpdate = 0;
    this.state = 'searching';
    this.pinchFrames = 0;
    this.releaseFrames = 0;
    this.lastTriggerAt = 0;
    this.tubeSince = 0;
    this.tubeFired = false;
    this.recovering = false;
    this.detectionErrors = 0;
    this.recoveryAttempts = 0;
    this.webglAvailable = true;
    this.canvas = null;
    this.ctx = null;
    this.onUnpinch = function () {};
    this.onTube = function () {};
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
    this.mode = (handlers && handlers.mode) || 'pinch';
    if (handlers) {
      if (handlers.onUnpinch) this.onUnpinch = handlers.onUnpinch;
      if (handlers.onTube) this.onTube = handlers.onTube;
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

  /** 切换识别目标：pinch → tube。保留同一 landmarker 与视频流。 */
  setMode(mode) {
    if (mode !== 'pinch' && mode !== 'tube') return;
    this.mode = mode;
    this.resetState();
    this.lastUiUpdate = 0;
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
    this.tubeSince = 0;
    this.tubeFired = false;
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
      this.tubeSince = 0;
      this.emitStatus(false, null, null);
      return;
    }

    if (this.mode === 'tube') {
      const metrics = this.analyzeTube(landmarks);
      this.updateTube(metrics, now);
      if (!this.video) return;
      if (now - this.lastUiUpdate >= 100) {
        this.lastUiUpdate = now;
        this.emitStatus(true, null, metrics);
      }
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
    if (!this.video) return;

    if (now - this.lastUiUpdate >= 100) {
      this.lastUiUpdate = now;
      this.emitStatus(true, ratio, null);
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

  /**
   * “单手筒状”判定（食指与拇指捏合成筒口，其余三指伸直并拢成筒身）：
   * 1) 食指尖(8)与拇指尖(4)靠近；
   * 2) 中指/无名指/小指伸直；
   * 3) 这三根手指方向大致平行；
   * 4) 这三根手指指尖间距不超过指根间距的若干倍（并拢而非张开）。
   * 所有阈值都可在 config.js 调整，便于实测校准。
   */
  analyzeTube(lm) {
    const c = this.config;
    const wrist = lm[0];
    const handSize = Math.max(distance3(wrist, lm[9]), 1e-4);

    // 1) 食指与拇指捏合（筒口）
    const pinchRatio = distance3(lm[4], lm[8]) / handSize;

    // 2) 中指(9→12) / 无名指(13→16) / 小指(17→20) 伸直，同时记录指向
    const mcpIdx = [9, 13, 17];
    const tipIdx = [12, 16, 20];
    let extended = 0;
    const dirs = [];
    for (let i = 0; i < 3; i++) {
      const mcp = lm[mcpIdx[i]];
      const tip = lm[tipIdx[i]];
      const denom = Math.max(distance3(mcp, wrist), 1e-4);
      if (distance3(tip, wrist) / denom >= c.fingerExtendRatio) extended += 1;
      dirs.push(unit(sub3(tip, mcp)));
    }

    // 3) 平行度：三指方向两两余弦相似度取平均（1 = 完全同向）
    const parallel = (
      dot3(dirs[0], dirs[1]) + dot3(dirs[0], dirs[2]) + dot3(dirs[1], dirs[2])
    ) / 3;

    // 4) 并拢度：指尖最大间距 / 指根最大间距（≤1 表示收拢，越大越张开）
    const mcpSpread = maxPairDistance([lm[9], lm[13], lm[17]]);
    const tipSpread = maxPairDistance([lm[12], lm[16], lm[20]]);
    const bundle = tipSpread / Math.max(mcpSpread, 1e-4);

    return { pinchRatio, extended, parallel, bundle, progress: 0 };
  }

  updateTube(metrics, now) {
    const c = this.config;
    const ok = metrics.pinchRatio <= c.tubePinchRatio
      && metrics.extended >= 3
      && metrics.parallel >= c.tubeParallelMin
      && metrics.bundle <= c.tubeBundleMax;

    if (!ok) {
      this.tubeSince = 0;
      this.state = 'searching';
      return;
    }
    if (this.tubeFired) return;

    if (!this.tubeSince) this.tubeSince = now;
    const elapsed = now - this.tubeSince;
    metrics.progress = Math.min(1, elapsed / c.tubeHoldMs);
    this.state = 'holding';

    if (elapsed >= c.tubeHoldMs) {
      this.tubeFired = true;
      this.state = 'blown';
      this.onTube();
    }
  }

  emitStatus(handDetected, ratio, metrics) {
    const m = metrics || { extended: 0, parallel: 0, bundle: 0, pinchRatio: 1, progress: 0 };
    const payload = {
      handDetected: handDetected,
      ratio: ratio,
      state: this.state,
      mode: this.mode,
      pinchRatio: m.pinchRatio,
      extended: m.extended,
      parallel: m.parallel,
      bundle: m.bundle,
      progress: m.progress || 0,
    };
    if (CONFIG.debug && handDetected) console.debug('[gesture] status=', payload);
    this.onStatus(payload);
  }
}
