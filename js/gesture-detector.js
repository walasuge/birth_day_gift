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
 * 手指卷曲度：指尖到指根直线距离 / 三段指节长度之和。
 * 伸直时≈1；越卷曲越小（指尖回弯靠近指根）。
 * 用它来区分“围成筒的卷曲”与“伸直并拢 / 握拳”。
 */
function fingerCurl(lm, mcp, pip, dip, tip) {
  const total = distance3(lm[mcp], lm[pip])
    + distance3(lm[pip], lm[dip])
    + distance3(lm[dip], lm[tip]);
  return distance3(lm[mcp], lm[tip]) / Math.max(total, 1e-4);
}

/**
 * 手势识别模块，支持三种模式（对应五个动画阶段）：
 *   pinch  —— 捏合后松开（onUnpinch）→ 第一段
 *   tube   —— 单手筒状：拇指与食指捏合成筒口，四指卷曲围成筒身，
 *             保持 3 秒作为“对着屏幕吹气”的代理（onTube）→ 第二段
 *   origin —— 重新捏合记录原点（onOrigin），随后按食指指尖与原点的距离
 *             线性输出 0~1 进度（onTrack）→ 第三段；移动中松开捏合时
 *             触发 onOriginRelease（动画倒退到首帧并暂停跟踪），再次捏合
 *             会以新位置为原点重新开始；超过最大距离时只触发一次
 *             onBeyondMax → 第四/五段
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
      tubePinchRatio: c.tubePinchRatio || 0.45,
      tubeCurlMin: c.tubeCurlMin || 0.45,
      tubeCurlMax: c.tubeCurlMax || 0.85,
      originPinchRatio: c.originPinchRatio || 0.38,
      originMaxDistance: c.originMaxDistance || 0.33,
      originNeedReleaseFirst: c.originNeedReleaseFirst !== false,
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
    // 第三阶段：原点与距离跟踪
    this.origin = null;
    this.originSet = false;
    this.originAwaitingRelease = false;
    this.originLocked = false; // 松开后等待重新捏合，期间手的位置不影响进度
    this.originReleaseFrames = 0;
    this.originProgress = 0;
    this.beyondMaxFired = false;
    this.lastOriginMetrics = null;
    this.recovering = false;
    this.detectionErrors = 0;
    this.recoveryAttempts = 0;
    this.webglAvailable = true;
    this.canvas = null;
    this.ctx = null;
    this.onPinch = function () {};
    this.onUnpinch = function () {};
    this.onTube = function () {};
    this.onOrigin = function () {};
    this.onOriginRelease = function () {};
    this.onTrack = function () {};
    this.onBeyondMax = function () {};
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
      if (handlers.onPinch) this.onPinch = handlers.onPinch;
      if (handlers.onUnpinch) this.onUnpinch = handlers.onUnpinch;
      if (handlers.onTube) this.onTube = handlers.onTube;
      if (handlers.onOrigin) this.onOrigin = handlers.onOrigin;
      if (handlers.onOriginRelease) this.onOriginRelease = handlers.onOriginRelease;
      if (handlers.onTrack) this.onTrack = handlers.onTrack;
      if (handlers.onBeyondMax) this.onBeyondMax = handlers.onBeyondMax;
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

  /** 切换识别目标：pinch → tube → origin。保留同一 landmarker 与视频流。 */
  setMode(mode) {
    if (mode !== 'pinch' && mode !== 'tube' && mode !== 'origin') return;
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
    this.origin = null;
    this.originSet = false;
    this.originAwaitingRelease = !this.config.originNeedReleaseFirst;
    this.originLocked = false;
    this.originReleaseFrames = 0;
    this.originProgress = 0;
    this.beyondMaxFired = false;
    this.lastOriginMetrics = null;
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
      // 原点已设定后手暂时丢失：保持上一次距离/进度，避免跳回第一帧
      this.emitStatus(false, null, this.mode === 'origin' ? this.lastOriginMetrics : null);
      return;
    }

    if (this.mode === 'origin') {
      this.updateOrigin(landmarks, now);
      if (!this.video) return;
      if (now - this.lastUiUpdate >= 100) {
        this.lastUiUpdate = now;
        this.emitStatus(true, null, this.lastOriginMetrics);
      }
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
        this.onPinch(ratio);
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
   * “单手筒状”的判定：
   *   从正面看，拇指与食指指尖相接合成筒口；食指、中指、无名指、小指
   *   都像食指一样适度卷曲，围出一个圆环（筒身），而不是伸直并拢或握拳。
   *
   * 量化方式：
   *   1) pinchRatio = 拇指尖(4)与食指尖(8)距离 / 手掌尺寸 —— 筒口是否闭合；
   *   2) 四指各自的 fingerCurl —— 越接近 0 卷曲越厉害，1 为伸直；
   *      要求全部卷曲（maxCurl ≤ tubeCurlMax），但不能是握拳（minCurl ≥ tubeCurlMin）。
   * 阈值都可在 config.js 调整。
   */
  analyzeTube(lm) {
    const c = this.config;
    const wrist = lm[0];
    const handSize = Math.max(distance3(wrist, lm[9]), 1e-4);

    // 1) 筒口：拇指尖与食指尖相接
    const pinchRatio = distance3(lm[4], lm[8]) / handSize;

    // 2) 四指卷曲度：食指(5,6,7,8) / 中指(9,10,11,12) / 无名指(13,14,15,16) / 小指(17,18,19,20)
    const curls = [
      fingerCurl(lm, 5, 6, 7, 8),
      fingerCurl(lm, 9, 10, 11, 12),
      fingerCurl(lm, 13, 14, 15, 16),
      fingerCurl(lm, 17, 18, 19, 20),
    ];
    const maxCurl = Math.max.apply(null, curls);
    const minCurl = Math.min.apply(null, curls);
    const avgCurl = curls.reduce((a, b) => a + b, 0) / curls.length;

    return { pinchRatio, curls, maxCurl, minCurl, avgCurl, progress: 0 };
  }

  updateTube(metrics, now) {
    const c = this.config;
    const ok = metrics.pinchRatio <= c.tubePinchRatio
      && metrics.maxCurl <= c.tubeCurlMax
      && metrics.minCurl >= c.tubeCurlMin;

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

  /** 保存第三阶段的状态数据，供 UI 与 debug 使用 */
  setOriginMetrics(pinchRatio, progress, ready, distance) {
    this.lastOriginMetrics = {
      pinchRatio: pinchRatio,
      progress: progress,
      distance: distance || 0,
      maxDistance: this.config.originMaxDistance,
      ready: Boolean(ready),
      curls: [],
      maxCurl: 0,
      minCurl: 0,
      avgCurl: 0,
    };
  }

  /**
   * 第三阶段：
   *   A) 等待捏合：设定原点 = 当前食指指尖(8)的图像归一化坐标 (x, y)。
   *      默认要求先“松开一次”再捏合，避免第二阶段的筒状姿势直接误设原点。
   *   B) 跟踪距离：当前食指指尖与原点的屏幕平面距离 ÷ originMaxDistance = 0~1 进度。
   *      距离用 aspect 修正 x，保证水平/垂直移动得到同样的度量（单位：画面高度比例）。
   *      距离 ≥ originMaxDistance 时只触发一次 onBeyondMax。
   *   C) 跟踪中松开捏合：停止响应手的位置并触发 onOriginRelease（动画快速倒退到首帧）；
   *      此后必须重新捏合，新捏合点成为新原点，进度从 0 重新开始。
   */
  updateOrigin(lm, now) {
    const c = this.config;
    const wrist = lm[0];
    const middleMcp = lm[9];
    const handSize = Math.max(distance3(wrist, middleMcp), 1e-4);
    const pinchRatio = distance3(lm[4], lm[8]) / handSize;

    if (!this.originSet) {
      // 松开后等待重新捏合：手的位置不再影响进度，新捏合点成为新原点
      if (this.originLocked) {
        if (pinchRatio <= c.originPinchRatio) {
          this.pinchFrames += 1;
          if (this.pinchFrames >= c.stableFrames) this.setOrigin(pinchRatio, lm[8]);
        } else {
          this.pinchFrames = 0;
          this.state = 'originReleased';
          this.setOriginMetrics(pinchRatio, 0, false, 0);
        }
        return;
      }

      // 首次设定原点前要求先松开，避免筒状姿势直接误设
      if (!this.originAwaitingRelease) {
        if (pinchRatio >= c.pinchExitRatio) {
          this.originAwaitingRelease = true;
        } else {
          this.state = 'searching';
          this.setOriginMetrics(pinchRatio, 0, false, 0);
          return;
        }
      }
      if (pinchRatio <= c.originPinchRatio) {
        this.pinchFrames += 1;
        if (this.pinchFrames >= c.stableFrames) this.setOrigin(pinchRatio, lm[8]);
      } else {
        this.pinchFrames = 0;
        this.state = 'searching';
        this.setOriginMetrics(pinchRatio, 0, false, 0);
      }
      return;
    }

    // 已设定原点：移动中松开捏合 → 停止跟踪，请求动画倒退到首帧
    if (pinchRatio >= c.pinchExitRatio) {
      this.originReleaseFrames += 1;
      if (this.originReleaseFrames >= c.stableFrames) this.releaseOrigin(pinchRatio);
      return;
    }
    this.originReleaseFrames = 0;

    const aspect = c.processWidth / c.processHeight;
    const dx = (lm[8].x - this.origin.x) * aspect;
    const dy = (lm[8].y - this.origin.y);
    const distance = Math.hypot(dx, dy);
    const progress = Math.min(1, distance / c.originMaxDistance);
    this.originProgress = progress;
    this.state = 'tracking';
    this.setOriginMetrics(pinchRatio, progress, true, distance);
    this.onTrack(progress, this.origin, {
      distance: distance,
      maxDistance: c.originMaxDistance,
      pinchRatio: pinchRatio,
    });

    if (!this.beyondMaxFired && distance >= c.originMaxDistance) {
      this.beyondMaxFired = true;
      this.state = 'beyondMax';
      this.onBeyondMax(distance);
    }
  }

  /** 记录原点（首次或重新捏合），进度归零并通知 UI */
  setOrigin(pinchRatio, point) {
    this.origin = { x: point.x, y: point.y, z: point.z || 0 };
    this.originSet = true;
    this.originLocked = false;
    this.pinchFrames = 0;
    this.originReleaseFrames = 0;
    this.originProgress = 0;
    this.beyondMaxFired = false;
    this.state = 'originReady';
    this.setOriginMetrics(pinchRatio, 0, true, 0);
    this.onOrigin(this.origin);
  }

  /** 松开捏合：清除原点并锁定跟踪，直到下一次捏合 */
  releaseOrigin(pinchRatio) {
    this.originSet = false;
    this.originLocked = true;
    this.origin = null;
    this.originProgress = 0;
    this.pinchFrames = 0;
    this.originReleaseFrames = 0;
    this.state = 'originReleased';
    this.setOriginMetrics(pinchRatio, 0, false, 0);
    this.onOriginRelease();
  }

  emitStatus(handDetected, ratio, metrics) {
    const m = metrics || { pinchRatio: 1, curls: [], maxCurl: 1, minCurl: 1, avgCurl: 1, progress: 0 };
    const payload = {
      handDetected: handDetected,
      ratio: ratio,
      state: this.state,
      mode: this.mode,
      pinchRatio: m.pinchRatio,
      curls: m.curls,
      maxCurl: m.maxCurl,
      minCurl: m.minCurl,
      avgCurl: m.avgCurl,
      progress: m.progress || 0,
      distance: m.distance || 0,
      maxDistance: m.maxDistance || 0,
      ready: Boolean(m.ready),
    };
    if (CONFIG.debug && handDetected) console.debug('[gesture] status=', payload);
    this.onStatus(payload);
  }
}
