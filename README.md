# 生日礼物 · 手势触发动画

一个**纯静态、无构建步骤**的单页网站，包含五段手势驱动的占位动画：

1. 识别到“捏合后松开”（unpinch）→ 第一段动画播放一次并循环尾段；
2. 随后提示用户“吹屏幕”→ 识别到“单手筒状”（拇指与食指捏合成筒口，食指/中指/无名指/小指四指都像食指一样卷曲围成筒身）并保持 3 秒（本项目对吹气的代理假设）→ 第二段动画播放一次并循环尾段；
3. 重新捏合拇指与食指，记录该点为**原点**，开始播放第三段动画。**动画进度由食指指尖与原点的距离线性决定**：距离 0 → 第一帧，最大距离 → 最后一帧，50% → 中间帧，依次类推；最大距离是固定值（`0.33`，画面高度比例，为最初 `0.55` 的 60%），与动画时长无关。移动过程中若松开捏合，动画会快速倒退到首帧并暂停跟踪；再次捏合时以新位置为原点重新开始；
4. 距离超过最大值 → 第四段动画播放一次；
5. 第四段结束 → 第五段动画循环播放。

可直接托管在 GitHub Pages，也兼容 Safari、微信内置浏览器等手机浏览器。

视觉上采用**黑白灰的杂志 / 编辑风格**：白底、细黑裁切框、Times 衬线大标题与 `A GIFT FOR YOU` 眉题，页眉两侧带 `No. 01` / `MMXXVI` 编号；动画在整屏正中放大约 1.12 倍呈现。占位动画本身仍保留原有金/粉配色，替换为真实动画后可自然融入黑白版面。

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

页面打开后会**自动请求摄像头权限**，无需点击按钮。先把手放到镜头前，用拇指和食指捏合，再松开，第一段动画启动；随后页面提示“对着屏幕吹气”，此时**拇指与食指指尖相接合成筒口，食指、中指、无名指、小指四指都像食指一样卷曲围成筒身**，保持 3 秒，第二段动画启动。接着先松开手，再次捏合拇指与食指设定原点；保持捏合移动手部：离原点越远，第三段动画越往后；超过最大距离后自动播放第四段一次，最后进入第五段循环。

页面固定为一屏、不可滚动（溢出内容直接裁切），动画在黑白杂志版式中居中放大。测试按钮、状态栏和摄像头小窗默认隐藏，按 **T** 键可显示/隐藏调试面板（含镜像预览小窗）。

> **重要**：摄像头 API 只能在“安全上下文”下使用。`localhost` 和 `https://` 是安全上下文；直接双击 `index.html` 用 `file://` 打开，或用 `http://192.168.x.x` 局域网地址在手机上打开，都**无法**调用摄像头。详见 [第 6 节](#6-手机真机测试)。

> 修改 CSS / JS 后若页面表现未更新，请强制刷新（`Ctrl+F5`，macOS 为 `Cmd+Shift+R`）以排除浏览器对静态资源的缓存。

没有摄像头或想先验证动画流程时，先按 **T** 打开调试面板，再点击其中的“直接测试”按钮：第一段、第二段、第三段（拖动滑块可线性控制进度 0%~100%）、第四/五段。再按 **T** 可恢复纯净展示界面。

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
       ↓ 页面加载即自动请求权限 → 加载本地 MediaPipe 模型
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
  第二段动画 FINAL_INTRO（2.6s）→ animationend → FINAL_LOOP（循环 1.2s）
       ↓ 同时（摄像头保持开启）
  detector.setMode('origin')，页面提示重新捏合
阶段 3（origin 模式）
  先松开 → 捏合拇指与食指 → 记录食指指尖位置为“原点”→ 一次性触发
       ↓
  第三段动画 SCRUB：保持捏合并移动
       ↓
  距离 ÷ 固定最大距离 = 0~1 进度 → 线性映射到动画时间轴（暂停动画 + 负 delay）
       ↓ 若中途松开捏合
  动画快速倒退到首帧（rewindDurationMs），暂停响应手的位置
       ↓ 重新捏合
  新捏合点成为新原点，进度归零重新开始
       ↓ 距离 ≥ 最大距离（只触发一次）
阶段 4
  第四段动画 CLIMAX 播放一次（2.2s）→ animationend
       ↓
阶段 5
  第五段动画 END_LOOP 循环播放（1.4s）
```

阶段 1/2 的原点设定、超过最大距离各只触发一次；超过最大距离后默认关闭摄像头并停止识别（可在 config 中关闭）。“关闭摄像头”按钮位于按 T 打开的调试面板中，会停止视频轨与识别；刷新页面即可重新开始一轮会话。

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
├── index.html                  # 页面骨架：舞台、手势提示、隐藏的调试面板与预览窗
├── css/
│   └── style.css               # 移动端布局 + 五段动画 keyframes + 场景切换
├── js/
│   ├── config.js               # 所有可调参数（阈值、距离、动画时长）
│   ├── camera.js               # 摄像头权限 / 视频流生命周期
│   ├── gesture-detector.js     # MediaPipe 推理 + pinch/tube/origin 状态机
│   ├── animation-player.js     # 五段动画状态机（含第三段逐帧 scrub）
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
| `originPinchRatio` | `0.38` | 重新捏合设定原点时，拇指尖与食指尖距离 ÷ 手掌尺寸的上限 |
| `originMaxDistance` | `0.33` | **最大距离固定值**，单位为“画面高度”的比例（原 `0.55` 的 60%）；距离达到它时第三段到最后一帧并触发第四段，与动画时长无关 |
| `originNeedReleaseFirst` | `true` | 设定原点前是否要求先松开一次，避免筒状姿势误设原点；松开后重新捏合则直接以新位置为原点 |
| `stopCameraAfterBeyondMax` | `true` | 超过最大距离后关闭摄像头（识别本身一定会停止）；若关闭，摄像头预览继续保留 |

WebGL 探测：加载模型前会检测浏览器是否可用 WebGL；即使配置了 `delegate: 'GPU'`，在 WebGL 被禁用/受限的环境（例如开启隐私防护的 Brave、部分 WebView）也会自动改用 CPU，避免 `activeTexture` / `memory access out of bounds` 一类错误。CPU 委托不依赖 WebGL，因此 Safari、微信浏览器和手机浏览器都能正常工作。

阶段 1 的小徽章显示“距离比”；阶段 2 显示保持筒状的 3 秒进度；阶段 3 显示当前距离百分比（0% ~ 100%）。将 `CONFIG.debug` 改为 `true` 可在控制台打印每帧数值（`pinchRatio / curls / maxCurl / minCurl / avgCurl / progress / distance / maxDistance`），据此微调阈值。

**第三阶段的线性映射**：原点 = 捏合瞬间食指指尖(8)的图像归一化坐标。之后每帧计算当前食指指尖与原点的平面距离（x 方向乘 `processWidth / processHeight` 做宽高比修正，单位统一为画面高度比例），`progress = min(1, distance / originMaxDistance)`。动画通过“暂停状态 + `animation-delay = -progress × 动画时长`”精确定位：进度 0 为第一帧，0.5 为中间帧，1 为最后一帧。因此**把占位动画换成任意时长的新动画，最大移动距离仍由 `originMaxDistance` 固定不变**，只是同样的距离对应的时间轴位置不同。

跟踪期间一旦松开捏合（距离比 > `pinchExitRatio`，连续 `stableFrames` 帧），原点被清除、距离跟踪暂停，第三段在 `rewindDurationMs` 内快速倒退到首帧；之后只有重新捏合才会以新位置为原点重新开始，松开期间手的位置不再影响进度。

> 距离用的是 3D 关键点（含 z），并用“手腕(0) → 中指根部(9)”的距离做归一化，所以手离镜头远近不会显著影响阈值。
> “吹屏幕”的判定是**就地假设**：单手做筒状——拇指与食指指尖相接（筒口），食指、中指、无名指、小指四指都像食指一样卷曲围成圆环（筒身），保持 `tubeHoldMs`。
>
> **卷曲度**定义：`指尖到指根的直线距离 ÷ 三段指节长度之和`。伸直时 ≈ 1，卷曲越厉害越小。判定要求四指全部卷曲（`maxCurl ≤ tubeCurlMax`）且不是握拳（`minCurl ≥ tubeCurlMin`）。实测时打开 `CONFIG.debug`：`pinchRatio` 需小于 `tubePinchRatio`，四指的 `curls` 都应落在 `[tubeCurlMin, tubeCurlMax]` 区间内。难触发时优先放宽 `tubeCurlMax` 与 `tubePinchRatio`；若握拳也触发，则调高 `tubeCurlMin`。
>
> 注意：这里的“筒”不是三指伸直并拢，也不是握拳，而是四指适度卷曲、围出一个空心的圆环；食指因与拇指相接而自然卷曲，其余三指要做同样的卷曲动作。
>
> 之所以不用“手放平、手心向上”，是因为该姿势要求手与镜头近乎垂直，摄像头难以稳定识别手型；筒状手势从正面就能被可靠检测。

### 动画时长

`animation` 下的七个时长会在运行时写入 CSS 变量：
`--intro-duration` / `--tail-duration` / `--final-duration` / `--final-tail-duration` /
`--scrub-duration` / `--climax-duration` / `--endloop-duration`（另有 JS 参数 `rewindDurationMs = 320ms`，控制松开捏合后的倒退速度）。

注意：`--scrub-duration` 只决定第三段动画的时间轴长度，**不改变手势的最大距离**；
最大距离始终由 `CONFIG.gesture.originMaxDistance`（当前 `0.33`）决定。

### 换成真正的动画（替换位置）

五段动画的占位内容和关键帧位置如下：

| 动画 | HTML 位置 | CSS 关键帧 | 触发点 |
| --- | --- | --- | --- |
| 第一段（礼物） | `index.html` → `.scene--one` 内的 `.animation` | `gift-intro / gift-tail / sparkle-intro / sparkle-tail / halo-intro / halo-tail` | `animation-player.js` 的 `playOnce()` |
| 第二段（吹气后） | `index.html` → `.scene--two` 内的 `.final` | `final-enter / final-tail / final-sparkle-enter / final-sparkle-tail` | `animation-player.js` 的 `playFinal()` |
| 第三段（距离驱动） | `index.html` → `.scene--three` 内的 `.scrub` | `scrub-move` | `animation-player.js` 的 `startScrub()` / `setScrubProgress()` |
| 第四段（超限一次） | `index.html` → `.scene--four` 内的 `.climax` | `climax-enter` | `animation-player.js` 的 `playClimax()` |
| 第五段（循环） | `index.html` → `.scene--five` 内的 `.endloop` | `endloop-tail` | `animation-player.js` 的 `enterEndLoop()` |

替换步骤：

1. 用真实素材（图片序列 / Lottie / 视频）替换对应 `.scene` 里的节点；
2. 在 `css/style.css` 中让静止状态保持不动；
3. 保留 `.stage` 上的 `is-intro / is-loop / is-final-intro / is-final-loop / is-scrub / is-climax / is-end-loop` 状态类；
4. `animation-player.js` 通过 `gift` 元素上 `gift-intro`、`final` 元素上 `final-enter`、`climax` 元素上 `climax-enter` 的 `animationend` 事件切换下一段。若换成视频/Lottie，可改为监听它们的 `ended` 事件，或直接在 `enterLoop()` / `enterFinalLoop()` / `enterEndLoop()` 中用定时器。
5. **第三段必须保持“可逐帧定位”**：当前做法是给 `.scrub` 声明 `animation: ... paused both`，再由 `setScrubProgress()` 设置负 `animation-delay`。若换成视频，可用 `video.currentTime = progress * video.duration`；若换成图片序列，可直接按 `Math.round(progress * (总帧数 - 1))` 切换图片。无论哪种方式，都要保留进度 0→首帧、1→末帧的线性关系。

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
| 看不到手 / 识别不到 | 确保光线充足、手完整入镜；按 T 打开调试面板查看预览小窗与状态徽章 |
| 一直触发不了 | 观察徽章的“距离比”：捏合时需 < 0.38，松开时需 > 0.52；可调低 `stableFrames` |
| 频繁误触发 | 提高 `pinchExitRatio`、增大 `cooldownMs` 或 `stableFrames` |
| 设定不了原点 | 先松开手（距离比 > 0.52），再捏合拇指与食指并保持约 3 帧；若仍不行，调高 `originPinchRatio` 或设 `originNeedReleaseFirst: false` |
| 第三段动画进度跳变 / never 到最后一帧 | 观察徽章百分比与 `CONFIG.debug` 的 `distance`；达到 1.0 即触发第四段。想更快触发就调小 `originMaxDistance`，想更慢就调大（与动画时长无关） |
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
