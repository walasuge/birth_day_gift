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

    // —— 第二阶段：假想“吹屏幕”= 单手筒状（拇指与食指捏合成筒口，四指卷曲围成筒身）——
    tubeHoldMs: 3000, // 保持筒状多久视为“吹了”
    tubePinchRatio: 0.45, // 食指尖与拇指尖距离 / 手掌尺寸，小于此值视为筒口闭合
    // 卷曲度 = 指尖到指根直线距离 / 三段指节总长：伸直≈1，越卷曲越小
    tubeCurlMin: 0.45, // 下限：低于此值视为握拳（卷得太厉害），不触发
    tubeCurlMax: 0.85, // 上限：高于此值视为手指伸直，不触发

    // —— 第三阶段：重新捏合设定原点，移动距离驱动第三段动画进度 ——
    originPinchRatio: 0.38, // 与第一阶段相同：拇指食指距离比小于此值视为捏合
    originMaxDistance: 0.33, // 最大距离，单位为“画面高度”的比例（与动画时长无关，固定值；原 0.55 的 60%）
    originNeedReleaseFirst: true, // 设定原点前是否要求先松开一次（避免筒状姿势直接误设）
    // 移动中松开捏合：动画快速倒退到首帧，且不再响应手的位置，直到重新捏合设定新原点

    // —— 兼容性与性能设置 ——
    delegate: 'CPU', // 'CPU' 最稳；GPU 更快，但个别显卡驱动会触发 WASM 报错
    processWidth: 640, // 先把摄像头帧画到固定尺寸 canvas 再推理，避免分辨率变化导致异常
    processHeight: 480,
    minFrameIntervalMs: 33, // 推理节流，约 30fps
    stopCameraAfterBeyondMax: true, // 超过最大距离后关闭摄像头，第四/五段自行播放
  },

  animation: {
    introDurationMs: 3200, // 第一段动画首次播放时长
    tailDurationMs: 1000, // 第一段循环的“最后一段”时长（约等于 intro 的最后 30%）
    finalDurationMs: 2600, // 第二段（吹气后）动画首次播放时长
    finalTailDurationMs: 1200, // 第二段循环尾段时长
    scrubDurationMs: 3000, // 第三段动画总时长：只决定 0~1 进度映射到哪个时间点，不影响最大距离
    rewindDurationMs: 320, // 松开捏合后第三段动画倒退回首帧的时长
    climaxDurationMs: 2200, // 第四段动画播放一次的时长
    endLoopDurationMs: 1400, // 第五段循环时长
  },

  // 打开后在控制台打印每帧的手势数值，方便校准阈值
  debug: false,
};
