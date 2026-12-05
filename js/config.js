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
  },

  gesture: {
    // 拇指尖(4)与食指尖(8)的距离 / 手掌尺寸(0→9)，越小表示捏得越紧
    pinchEnterRatio: 0.28, // 小于此值才确认“完全捏合”（触发用，宁严勿松）
    pinchExitRatio: 0.55, // 大于此值视为“松开”（迟滞区间避免抖动）
    stableFrames: 5, // 连续多少帧满足条件才确认状态
    cooldownMs: 1200, // 两次触发之间的最短间隔

    // cover.mp4 进度映射（与触发阈值分离：更早开始、覆盖更大手指范围）
    coverOpenRatio: 0.9, // 大于等于此值视为完全松开 = 封面首帧
    coverPinchRatio: 0.28, // 小于等于此值视为完全捏合 = 封面末帧

    // 兼容性与性能设置
    delegate: 'CPU', // 'CPU' 最稳；GPU 更快，但个别显卡驱动会触发 WASM 报错
    processWidth: 640,
    processHeight: 480,
    minFrameIntervalMs: 33, // 推理节流，约 30fps
    stopCameraAfterTrigger: true, // 触发动画后关闭摄像头
  },

  // 打开后在控制台打印每帧的手势数值，方便校准阈值
  debug: false,
};
