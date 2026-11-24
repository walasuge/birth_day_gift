# 生日礼物 · 手势触发动画

一个**纯静态、无构建步骤**的单页网站，包含两段手势驱动的占位动画：

1. 识别到“捏合后松开”（unpinch）→ 第一段动画播放一次并循环尾段；
2. 随后提示用户“吹屏幕”→ 识别到“单手筒状”（拇指与食指捏合成筒口，食指/中指/无名指/小指四指都像食指一样卷曲围成筒身）并保持 3 秒（本项目对吹气的代理假设）→ 第二段动画播放一次并循环尾段。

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

点击 **“开启摄像头”** 并允许权限，页面右下角会出现镜像的摄像头小窗。先把手放到镜头前，用拇指和食指捏合，再松开，第一段动画启动；随后页面提示“对着屏幕吹气”，此时**拇指与食指指尖相接合成筒口，食指、中指、无名指、小指四指都像食指一样卷曲围成筒身**，保持 3 秒，第二段动画启动。

> **重要**：摄像头 API 只能在“安全上下文”下使用。`localhost` 和 `https://` 是安全上下文；直接双击 `index.html` 用 `file://` 打开，或用 `http://192.168.x.x` 局域网地址在手机上打开，都**无法**调用摄像头。详见 [第 6 节](#6-手机真机测试)。

没有摄像头或想先验证动画流程时，点击页面底部的 **“没有摄像头？点此直接测试第一段动画”** 和 **“直接测试第二段动画”**。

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
页面加载 → 第一段动画静止（IDLE）
       ↓ 点击“开启摄像头”→ 请求权限 → 加载本地 MediaPipe 模型
阶段 1（pinch 模式）
  拇指与食指靠近 → “已捏合”
       ↓
  两指分开并保持若干帧（unpinch）→ 一次性触发
       ↓
  第一段动画 INTRO（播放一次 3.2s）→ animationend → LOOP_TAIL（循环 1s）
       ↓ 同时
  detector.setMode('tube')，页面显示吹气提示与 3 秒进度条
阶段 2（tube 模式）
  拇指与食指指尖相接（筒口）+ 四指卷曲围成圆环（筒身）→ 开始累计时间
       ↓ 保持 3 秒
  视为“吹了屏幕”→ 一次性触发
       ↓
  停止识别（默认关闭摄像头）→ 第二段动画 FINAL_INTRO（2.6s）
       ↓ animationend
  FINAL_LOOP（循环 1.2s）
```

每个阶段只触发一次；手动重新点击“开启摄像头”会重置状态并开始新一轮会话。“关闭摄像头”按钮会停止视频轨与识别。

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
| `tubeHoldMs` | `3000` | 保持筒状手势多久视为“吹了” |
| `tubePinchRatio` | `0.45` | 食指尖与拇指尖距离 ÷ 手掌尺寸，小于该值视为筒口闭合 |
| `tubeCurlMin` | `0.45` | 卷曲度下限，低于此值算握拳（卷得过度），不触发 |
| `tubeCurlMax` | `0.85` | 卷曲度上限，高于此值算手指伸直，不触发 |
| `delegate` | `CPU` | 推理后端；`CPU` 最稳，`GPU` 更快但个别显卡驱动会报 WASM 错误 |
| `processWidth` / `processHeight` | `640` / `480` | 摄像头帧会先画到固定尺寸的离屏 canvas 再推理，避免分辨率变化引发异常 |
| `minFrameIntervalMs` | `33` | 推理节流，约 30fps |
| `stopCameraAfterBlow` | `true` | 第二阶段触发后关闭摄像头（识别本身一定会停止） |

WebGL 探测：加载模型前会检测浏览器是否可用 WebGL；即使配置了 `delegate: 'GPU'`，在 WebGL 被禁用/受限的环境（例如开启隐私防护的 Brave、部分 WebView）也会自动改用 CPU，避免 `activeTexture` / `memory access out of bounds` 一类错误。CPU 委托不依赖 WebGL，因此 Safari、微信浏览器和手机浏览器都能正常工作。

阶段 1 的小徽章会实时显示“距离比”；阶段 2 会显示筒口捏合度与 3 秒进度。将 `CONFIG.debug` 改为 `true` 可在控制台打印每帧数值（`pinchRatio / curls / maxCurl / minCurl / avgCurl`），据此微调阈值。

> 距离用的是 3D 关键点（含 z），并用“手腕(0) → 中指根部(9)”的距离做归一化，所以手离镜头远近不会显著影响阈值。
> “吹屏幕”的判定是**就地假设**：单手做筒状——拇指与食指指尖相接（筒口），食指、中指、无名指、小指四指都像食指一样卷曲围成圆环（筒身），保持 `tubeHoldMs`。
>
> **卷曲度**定义：`指尖到指根的直线距离 ÷ 三段指节长度之和`。伸直时 ≈ 1，卷曲越厉害越小。判定要求四指全部卷曲（`maxCurl ≤ tubeCurlMax`）且不是握拳（`minCurl ≥ tubeCurlMin`）。实测时打开 `CONFIG.debug`：`pinchRatio` 需小于 `tubePinchRatio`，四指的 `curls` 都应落在 `[tubeCurlMin, tubeCurlMax]` 区间内。难触发时优先放宽 `tubeCurlMax` 与 `tubePinchRatio`；若握拳也触发，则调高 `tubeCurlMin`。
>
> 注意：这里的“筒”不是三指伸直并拢，也不是握拳，而是四指适度卷曲、围出一个空心的圆环；食指因与拇指相接而自然卷曲，其余三指要做同样的卷曲动作。
>
> 之所以不用“手放平、手心向上”，是因为该姿势要求手与镜头近乎垂直，摄像头难以稳定识别手型；筒状手势从正面就能被可靠检测。

### 动画时长

`animation` 下的四个时长会在运行时写入 CSS 变量：
`--intro-duration` / `--tail-duration` / `--final-duration` / `--final-tail-duration`。

### 换成真正的动画（替换位置）

两段动画的占位内容和关键帧位置如下：

| 动画 | HTML 位置 | CSS 关键帧 | 触发点 |
| --- | --- | --- | --- |
| 第一段（礼物） | `index.html` → `.scene--one` 内的 `.animation` | `gift-intro / gift-tail / sparkle-intro / sparkle-tail / halo-intro / halo-tail` | `animation-player.js` 的 `playOnce()` |
| 第二段（吹气后） | `index.html` → `.scene--two` 内的 `.final` | `final-enter / final-tail / final-sparkle-enter / final-sparkle-tail` | `animation-player.js` 的 `playFinal()` |

替换步骤：

1. 用真实素材（图片序列 / Lottie / 视频）替换对应 `.scene` 里的节点；
2. 在 `css/style.css` 中让静止状态保持不动；
3. 保留 `.stage.is-intro` / `.stage.is-loop`（第一段）与 `.stage.is-final-intro` / `.stage.is-final-loop`（第二段）四个状态类；
4. `animation-player.js` 通过 `gift` 元素上 `gift-intro`、以及 `final` 元素上 `final-enter` 的 `animationend` 事件切入循环尾段。若换成视频/Lottie，可改为监听它们的 `ended` 事件，或直接在 `enterLoop()` / `enterFinalLoop()` 中用定时器。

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
