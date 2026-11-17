# 生日礼物 · 手势触发动画

一个**纯静态、无构建步骤**的单页网站：页面中央默认是一段静止的占位动画，当摄像头识别到“捏合后松开”（unpinch）手势时，动画完整播放一次，随后无限循环播放最后一段。

可直接托管在 GitHub Pages，也兼容 Safari、微信内置浏览器等手机浏览器。

---

## 1. 快速开始

### 本地预览（推荐方式）

```bash
# 在项目根目录执行（任选其一）
python -m http.server 8000
# 或
npx serve .
```

然后打开：

```
http://localhost:8000
```

点击 **“开启摄像头”** 并允许权限，页面右下角会出现镜像的摄像头小窗。先把手放到镜头前，用拇指和食指捏合，再松开，即可看到动画启动。

> **重要**：摄像头 API 只能在“安全上下文”下使用。`localhost` 和 `https://` 是安全上下文；直接双击 `index.html` 用 `file://` 打开，或用 `http://192.168.x.x` 局域网地址在手机上打开，都**无法**调用摄像头。详见 [第 6 节](#6-手机真机测试)。

没有摄像头或想先验证动画流程时，点击页面底部的 **“没有摄像头？点此直接测试动画”**。

### 部署到 GitHub Pages（本项目未执行部署）

1. 把本仓库 push 到 GitHub。
2. 进入 `Settings → Pages`。
3. Build and deployment：
   - Source：`Deploy from a branch`
   - Branch：`main`，目录：`/ (root)`
4. 保存后等待构建完成，访问 `https://<用户名>.github.io/<仓库名>/`。

所有资源引用均为相对路径，带仓库子路径也能正常工作。GitHub Pages 自带 HTTPS，因此摄像头功能可直接用。

---

## 2. 功能与交互流程

```
页面加载 → 动画静止（IDLE）
       ↓ 点击“开启摄像头”
请求 getUserMedia → 显示预览小窗
       ↓
加载本地 MediaPipe 手势模型（首次约 20MB，之后走浏览器缓存）
       ↓
逐帧检测手部关键点
       ↓
拇指与食指靠近（pinch）→ 状态变为“已捏合”
       ↓
两指分开并保持若干帧（unpinch）→ 派发一次事件
       ↓
停止手势识别（默认也关闭摄像头）→ 动画进入 INTRO（播放一次，默认 3.2s）
       ↓ animationend
动画进入 LOOP_TAIL（循环最后一段，默认 1s），此后手势不再影响动画
```

**动画只由第一次 unpinch 触发**；之后即使继续做手势也不会重启或改变动画。若想重新用手势触发，需点击“开启摄像头”开启新一轮会话。

“关闭摄像头”按钮会停止视频轨并移除预览；“重新开启摄像头”可再次触发。

---

## 3. 工具链与技术选型

| 项目 | 选择 | 原因 |
| --- | --- | --- |
| 页面结构 | 原生 HTML + CSS | 零构建步骤，GitHub Pages 直接可用 |
| JavaScript | 原生 ES Modules | 模块化拆分，浏览器直接加载，无需打包器 |
| 手势识别 | `@mediapipe/tasks-vision@0.10.35` 的 `HandLandmarker` | 手机端实时性好、模型成熟；该版本自带无 SIMD 回退 |
| 模型 | `hand_landmarker.task`（float16，约 7.5MB） | Google 官方手部关键点模型 |
| 资源加载 | 全部内置在 `vendor/mediapipe/` | 不依赖 CDN，国内微信浏览器/离线环境也能加载 |
| 本地服务器 | `python -m http.server` 或 `npx serve` | 提供 localhost 安全上下文 |
| 版本控制 | Git（main 分支，按功能提交） | 变更清晰、可回溯 |

**运行时不需要 `npm install`**。`npm` 只在开发阶段用于下载并内置 MediaPipe 资源，产物已经提交进仓库。

第三方资源来源与许可：

- `@mediapipe/tasks-vision` — Apache License 2.0，Google LLC
  - `vendor/mediapipe/vision_bundle.mjs`
  - `vendor/mediapipe/wasm/vision_wasm_internal.*`（支持 SIMD 的设备）
  - `vendor/mediapipe/wasm/vision_wasm_nosimd_internal.*`（老设备的自动回退）
- `vendor/mediapipe/models/hand_landmarker.task` — MediaPipe 官方模型文件

---

## 4. 目录结构

```
birthday_gift/
├── index.html                  # 页面骨架：舞台、按钮、状态条、预览窗
├── css/
│   └── style.css               # 移动端布局 + 三段式动画 keyframes
├── js/
│   ├── config.js               # 所有可调参数（阈值、时长、预览开关）
│   ├── camera.js               # 摄像头权限 / 视频流生命周期
│   ├── gesture-detector.js     # MediaPipe 推理 + unpinch 状态机
│   ├── animation-player.js     # 动画状态机（IDLE → INTRO → LOOP_TAIL）
│   └── main.js                 # 入口：DOM 绑定与模块接线
├── vendor/mediapipe/           # 内置的 wasm / bundle / 模型（勿随意删除）
├── .gitignore
└── README.md
```

模块之间没有循环依赖；要替换手势方案，只需实现同样的 `load() / start() / stop()` 接口；要替换动画，只需改 CSS keyframes 和 HTML 里的占位节点。

---

## 5. 调参与替换占位动画

### 手势阈值（[`js/config.js`](js/config.js)）

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `pinchEnterRatio` | `0.38` | 拇指尖与食指尖距离 ÷ 手掌尺寸，小于该值算“捏合” |
| `pinchExitRatio` | `0.52` | 大于该值算“松开”；与上一个值形成迟滞区，防止抖动 |
| `stableFrames` | `3` | 连续满足多少帧才确认状态，避免误触发 |
| `cooldownMs` | `1200` | 两次触发之间的冷却时间 |
| `delegate` | `CPU` | 推理后端；`CPU` 最稳，`GPU` 更快但个别显卡驱动会报 WASM 错误 |
| `processWidth` / `processHeight` | `640` / `480` | 摄像头帧会先画到固定尺寸的离屏 canvas 再推理，避免分辨率变化引发异常 |
| `minFrameIntervalMs` | `33` | 推理节流，约 30fps |
| `stopCameraAfterTrigger` | `true` | 首次触发后关闭摄像头（手势识别本身一定会停止） |

WebGL 探测：加载模型前会检测浏览器是否可用 WebGL；即使配置了 `delegate: 'GPU'`，在 WebGL 被禁用/受限的环境（例如开启隐私防护的 Brave、部分 WebView）也会自动改用 CPU，避免 `activeTexture` / `memory access out of bounds` 一类错误。CPU 委托不依赖 WebGL，因此 Safari、微信浏览器和手机浏览器都能正常工作。

页面上的小徽章会实时显示当前“距离比”。如果总是触发不了或总是误触，观察该数值后微调上面两个阈值即可。将 `CONFIG.debug` 改为 `true` 可在控制台打印每帧数值。

> 距离用的是 3D 关键点（含 z），并用“手腕(0) → 中指根部(9)”的距离做归一化，所以手离镜头远近不会显著影响阈值。

### 动画时长

`animation.introDurationMs` 与 `animation.tailDurationMs` 会在运行时写入 CSS 变量 `--intro-duration` / `--tail-duration`。

### 换成真正的动画

当前占位动画由 `index.html` 中 `.gift` 和 `.sparkle` 节点 + `style.css` 中的 `gift-intro / gift-tail / sparkle-intro / sparkle-tail` 关键帧组成。替换为图片序列、Lottie 或视频时：

1. 在 HTML/Asset 中放入新素材；
2. 在 CSS 里让 `IDLE` 状态保持静止；
3. 保留 `.stage.is-intro` 与 `.stage.is-loop` 两个类名，以及 `animationend` 事件：
   `animation-player.js` 依赖 `gift` 元素上名为 `gift-intro` 的动画结束事件切入循环尾段。若改用其他实现方式，可在 `animationPlayer.enterLoop()` 中用定时器替代事件监听。

---

## 6. 手机真机测试

- **桌面浏览器**：`http://localhost:8000` 即可使用摄像头。
- **手机浏览器**：`localhost` 在手机上指向手机自身，因此无法通过局域网 IP 直接获得安全上下文。请选择以下任一方式：
  1. 先部署到 GitHub Pages（HTTPS），用手机打开部署后的地址；
  2. 使用 HTTPS 隧道（如 `cloudflared tunnel --url http://localhost:8000`）临时暴露 localhost；
  3. 使用本地受信任证书 + HTTPS 服务器（例如 `mkcert`），手机需安装并信任根证书。

移动端适配已包含：

- `viewport-fit=cover` + `env(safe-area-inset-*)` 适配刘海屏；
- `100dvh` 带回退，避免地址栏伸缩导致页面跳动；
- `<video playsinline webkit-playsinline muted autoplay>`，避免 iOS 强制全屏；
- 所有按钮 ≥ 44px 触摸区域，不依赖 hover；
- 预览画面镜像显示，符合前置摄像头直觉；
- 不依赖 CDN 或 Google 存储，降低微信内置浏览器加载失败概率。

---

## 7. 常见问题排查

| 现象 | 处理 |
| --- | --- |
| 提示“不是安全上下文” | 改用 `localhost` 或 HTTPS，不要用 `file://` 或局域网 IP |
| 权限被拒绝 | 在浏览器站点设置中重置摄像头权限后刷新 |
| 模型加载很慢 | 首次需下载约 20MB wasm/模型；之后走缓存。请保持网络稳定 |
| 看不到手 / 识别不到 | 确保光线充足、手完整入镜；查看右下角预览与状态徽章 |
| 一直触发不了 | 观察徽章的“距离比”：捏合时需 < 0.38，松开时需 > 0.52；可调低 `stableFrames` |
| 频繁误触发 | 提高 `pinchExitRatio`、增大 `cooldownMs` 或 `stableFrames` |
| Brave 中出现 `Couldn't create webGL 2 context` / `activeTexture` 报错 | 该浏览器默认限制 WebGL；代码已提前探测并强制走 CPU。若仍看到，请强制刷新以排除旧 `config.js` 缓存 |
| 控制台出现 `memory access out of bounds` 或 `ROI width and height must be > 0` | 已通过固定尺寸离屏 canvas + CPU 委托规避；若仍出现，请强制刷新（`Ctrl+F5`）以排除旧 `config.js` 缓存，或把 `delegate` 保持为 `CPU` |
| 控制台出现 `video.currentTime` 相关判断导致无反应 | 已修复：识别循环由 `requestAnimationFrame` 驱动，不再依赖 `currentTime` |
| 微信里页面空白 | 确认微信版本较新；检查控制台是否为 WebAssembly/ES Module 兼容性错误（本项目已内置无 SIMD 回退） |

---

## 8. Git 版本控制

仓库使用 `main` 分支，按功能拆分提交，提交信息采用 `类型: 简述` 格式（如 `feat: 添加手势识别模块`）。可用以下命令查看历史：

```bash
git log --oneline --graph
```

建议后续改动继续保持“一提交一目的”，并为调参、素材替换单独提交，方便回退。

---

## 9. 后续可扩展方向

- 加入多手势（张手、握拳、OK）映射到不同动画分支；
- 用 Lottie / 视频替换占位动画，并保留现有状态机接口；
- 增加左右手/多手检测与更复杂的手势组合；
- 加入音效与震动反馈（需用户手势解锁音频）；
- 增加“未授权摄像头”的降级动画路径。
