/**
 * 所有可调参数集中在这里。
 * 修改后刷新页面即可生效，不需要重新构建。
 */
export const CONFIG = {
  camera: {
    facingMode: 'user', // 'user' 前置 / 'environment' 后置
    width: 1280,
    height: 720,
    frameRate: 30,
    showPreview: true, // 右下角小圆窗，方便对准手势
  },

  gesture: {
    // —— 第一阶段：捏合 → 松开 ——
    // 拇指尖(4)与食指尖(8)的距离 / 手掌尺寸(0→9)，越小表示捏得越紧
    pinchEnterRatio: 0.38, // 小于此值视为“捏合”
    pinchExitRatio: 0.52, // 大于此值视为“松开”（迟滞区间避免抖动）
    stableFrames: 3, // 连续多少帧满足条件才确认状态
    cooldownMs: 1200, // 两次触发之间的最短间隔

    // —— 第二阶段：假想“吹屏幕”= 手放平、手心向上并保持 ——
    palmUpHoldMs: 3000, // 保持多久视为“吹了”
    fingerExtendRatio: 1.2, // 指尖到手腕距离 / 指根到手腕距离，大于此值算手指伸直
    palmFacingMin: 0.55, // 手掌平面朝向镜头的程度(0~1)，越大越接近正对手心

    // —— 兼容性与性能设置 ——
    delegate: 'CPU', // 'CPU' 最稳；GPU 更快，但个别显卡驱动会触发 WASM 报错
    processWidth: 640, // 先把摄像头帧画到固定尺寸 canvas 再推理，避免分辨率变化导致异常
    processHeight: 480,
    minFrameIntervalMs: 33, // 推理节流，约 30fps
    stopCameraAfterBlow: true, // 第二阶段触发后关闭摄像头，动画自行循环
  },

  animation: {
    introDurationMs: 3200, // 第一段动画首次播放时长
    tailDurationMs: 1000, // 第一段循环的“最后一段”时长（约等于 intro 的最后 30%）
    finalDurationMs: 2600, // 第二段（吹气后）动画首次播放时长
    finalTailDurationMs: 1200, // 第二段循环尾段时长
  },

  // 打开后在控制台打印每帧的手势数值，方便校准阈值
  debug: false,
};
