# 生日礼物 · 手势触发动画

一个**纯静态、无构建步骤**的单页生日礼物页面：

1. 页面加载后显示 `cover.mp4` 首帧。
2. 自动请求摄像头权限，识别手势。
3. 手指捏合程度实时控制 `cover.mp4` 进度：完全松开 = 第一帧，完全捏合 = 最后一帧；完全捏合前可随手势来回调整。
4. **完全捏合后再松开**时，播放一次 `intro.mp4`。
5. `intro.mp4` 播放结束后，回到开头状态（白色背景、文字、`cover.mp4` 首帧），提示文案变为“捏住手指贴贴”；之后不会进入 loop 动画。

页面采用黑白杂志风版式，支持 GitHub Pages 静态托管，也兼容手机浏览器（需 HTTPS / localhost 安全上下文）。

## 目录结构

```text
birthday_gift/
├── assets/
│   ├── cover.mp4        # 初始封面视频（按捏合程度控制进度）
│   ├── intro.mp4        # 完全捏合后松开时播放一次的动画
│   └── birthday_song1.MP3 # 触发时播放的音乐
├── css/
│   └── style.css        # 页面样式
├── js/
│   ├── config.js        # 可调参数
│   ├── camera.js        # 摄像头权限/视频流
│   ├── gesture-detector.js  # MediaPipe 手势识别
│   ├── animation-player.js  # cover.mp4 -> intro.mp4 -> loop.mp4 状态机
│   └── main.js          # 入口接线
├── vendor/mediapipe/    # 内置 MediaPipe 资源
├── index.html
└── README.md
```

## 快速开始

### 1. 放入素材

将你的视频放到 `assets/` 目录，并使用以下文件名：

- `assets/cover.mp4`：初始封面视频（进度由捏合程度控制）
- `assets/intro.mp4`：完全捏合后松开触发播放一次的 MP4

> 建议：MP4 使用 H.264 编码、`yuv420p`、带 `faststart`，兼容性最好。视频需要静音（页面已设置 `muted`），否则移动端可能禁止自动播放。

### 2. 本地预览

摄像头 API 需要安全上下文，请不要直接双击 `index.html` 用 `file://` 打开。

```bash
# 在项目根目录执行（任选其一）
python -m http.server 8000
# 或
npx serve .
```

浏览器打开 `http://localhost:8000`。

### 3. 调试

- 按 **T** 显示/隐藏调试面板（状态、摄像头预览、手动测试按钮）。
- 调试面板中的“没有摄像头？点此直接测试动画”可直接触发 `intro.mp4 -> loop.mp4`。

## 交互流程

```text
页面加载
  -> 显示 cover.mp4 第一帧
  -> 自动请求摄像头并加载手势模型

捏合拇指与食指（完全捏合前可来回调整）
  -> cover.mp4 进度随捏合程度变化（松开=首帧，完全捏合=末帧）
  -> 完全捏合后再松开（unpinch）
  -> 播放 intro.mp4（一次）
  -> intro.mp4 ended
  -> 回到开头（白色背景、文字、cover.mp4 首帧）
  -> 文案变为“捏住手指贴贴”，不再进入 loop 动画
```

默认在触发动画后关闭摄像头（`CONFIG.gesture.stopCameraAfterTrigger = true`）。

## 配置

编辑 [`js/config.js`](js/config.js)：

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `gesture.coverOpenRatio` | `0.90` | 手指距离比大于等于此值时，封面视频停在首帧 |
| `gesture.coverPinchRatio` | `0.28` | 手指距离比小于等于此值时，封面视频到末帧 |
| `gesture.pinchEnterRatio` | `0.28` | 小于此值且稳定后才确认“完全捏合”（触发条件） |
| `gesture.pinchExitRatio` | `0.55` | 大于此值且稳定后视为松开 |
| `gesture.stableFrames` | `5` | 连续满足多少帧才确认状态 |
| `gesture.cooldownMs` | `1200` | 触发冷却时间 |
| `gesture.stopCameraAfterTrigger` | `true` | 触发动画后关闭摄像头与识别 |
| `gesture.delegate` | `CPU` | MediaPipe 推理后端，CPU 最稳 |
| `debug` | `false` | 控制台打印每帧手势数值 |

## 部署到 GitHub Pages

1. 把仓库 push 到 GitHub。
2. `Settings -> Pages`。
3. Source 选择 `Deploy from a branch`，Branch 选择 `main`，目录选择 `/ (root)`。
4. 等待部署完成后访问 `https://<用户名>.github.io/<仓库名>/`。

所有资源使用相对路径，适合 GitHub Pages 子路径部署。摄像头功能需要 HTTPS，GitHub Pages 默认满足。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 提示不是安全上下文 | 使用 `localhost` 或 HTTPS，不要用 `file://` / 局域网 IP |
| 摄像头权限被拒绝 | 浏览器站点设置里重置摄像头权限后刷新 |
| 视频不播放 | 确认 `assets/intro.mp4`、`assets/loop.mp4` 存在；确认是 H.264 MP4；移动端必须 `muted + playsinline`（已设置） |
| 手势不触发 | 按 `T` 看调试面板距离比；捏合通常 < 0.38，松开 > 0.52，可调 `config.js` |
| 视频播放但有黑边/白边 | 让视频背景与页面一致，或调整 `css/style.css` 中 `.scene-media` 的 `object-fit/background` |

## Git

```bash
git status
git add -A
git commit -m "feat: simplify to cover image + intro mp4 + loop mp4"
```
