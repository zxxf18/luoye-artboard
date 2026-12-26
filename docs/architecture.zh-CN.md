# 架构与代码组织

面向后续开发的模块地图与必须遵守的约束。改动前先读这里，可以避开历史上踩过的坑。

## 模块分层

```
public/index.html          应用外壳：静态控件 + CSP + 资源清单
src/platform/app.js        装配入口：创建引擎并按依赖顺序挂载各 mount*() 模块
src/platform/drawing-tools.js     管理工具、颜色与分类笔号，切换工具前结束当前手势
src/platform/drawing-input.js     处理画纸指针、捕获、采样、印章连盖及滤镜定位
src/platform/drawing-session.js   跟踪编辑版本和手动保存基线
src/platform/draft-autosave.js    处理延迟保存、笔画结束、重试和放弃
src/platform/window-drafts.js     按窗口存储草稿并归档
src/platform/recording-drafts.js  在同一事务内比对录像版本并写入
src/ui/asset-library.js    图库和魔法袋，按分类记住页码并忽略已失效的异步选择
src/ui/asset-lists.js      按图库和魔法袋分别保存最近使用的素材 ID
src/ui/layer-panel.js      图层列表、操作按钮和焦点管理，关闭面板时释放预览
src/ui/first-visit.js      首次打开时的角色引导、控件高亮与气泡定位
src/ui/paper-guide.js      误点新画纸后的找回操作
src/core/engine.js         PaintEngine：图层模型、合成与缓存、采样合并、序列化
src/core/frame.js          相框九宫格绘制和竖版画纸的边纹适配
src/core/editor.js         EditorEngine：选区、填充、回放命令（继承 PaintEngine）
src/core/drawing.js        DrawingEngine：笔触/贴图/刮刮画/辅助对称（继承 EditorEngine）
src/core/brushes.js        12 种笔刷的绘制规则与渐变停靠点缓存
src/core/assist.js         对称几何（纯函数，含快速路径描述符）
src/core/paper-tools.js    画板级橡皮/变形手势（engine 首参的独立函数）
src/core/input-sampling.js 指针采样：合并样本 + 橡皮原始指针流判定
src/ui/animation-editor.js 小动画编辑器（独立的 DrawingEngine 实例 + 时间轴模型）
src/ui/fractal-studio.js   分形图案渲染、参数范围与独立图层落图
src/ui/fractal-panel.js    图案缩略图、预设原色和参数预览
src/ui/fractal-placement.js 分形按压预览、尺寸和旋转角度换算
src/ui/pixel-art.js        像素画编辑器（独立模型 + 弹窗）
UI 挂载模块                 classic-ui（编排）、classic-scratch（刮刮画面板）、
                           classic-mobile（小屏抽屉）、palette-ui、assist-ui、
                           studio-ui、gallery-ui、recorder-ui、text/creative/
                           music/materials/display/theme-ui、tool-feedback 等
```

编辑器入口把打开小动画和像素画的回调传给 `mountClassic`。首次点击工具时才挂载相应编辑器。图库打开时创建分类封面和当前页的卡片，隐藏时跳过窗口缩放引起的重排

分形按下时只在画纸上方挂载临时预览，松手时才写入一个图层。拖动距离不足 6 个屏幕像素按点击处理，超出后按画纸坐标的半径计算直径和方向。取消、失去指针捕获或切换工具都会丢弃预览

刮刮画将底色放在原画下方，覆盖层放在上方，刮笔只擦开覆盖层。普通画笔接着画在可见顶层，再次使用刮刮画会把覆盖层移回顶部。换色保留覆盖层的透明度，重盖和移除均可撤销。新录像记录 `scratchPalette: 2`，缺少该字段的旧录像沿用旧配色和图层顺序

图库与魔法袋各保留最近成功使用的 24 个不同素材。浏览和取消加载不会写入最近使用。两个入口在本机 localStorage 中各自更新 `recent` 字段，保留旧版写入的其他字段。读取时过滤清单中已移除的素材 ID，其他窗口的变更通过 storage 事件同步，读写失败时保留本次会话的列表

首次引导在初始化界面大小之前检查本机记录，首次启动即写入 `luoye-first-visit`。旧版写过 `luoye-ui-size` 或 `luoye-first-stroke` 的用户不再触发。存储不可用或离线版已提示找回草稿时跳过引导。人物和气泡在画纸外单独渲染，不进入作品、撤销历史或导出图片

## 画面合成与选区

- 取色和画夹预览共用 `paintPaperRegion`。静态画面复用不含辅助线的合成缓存，动画播放时按当前时间重新合成。取色只创建 1×1 输出，画夹预览长边最多 240 像素
- 选区内画笔按每次采样触及的图块裁剪。撤销仍保存整笔覆盖的图块，只有同一笔迹、图层、图块集合和选区掩码才能略过收笔时的再次裁剪
- 画纸橡皮在一次拖动内按图层复用选区投影，选区或图层变换改变时重新计算。矩形橡皮以四角映射后的包围盒确定要读取的图块
- 相框保留四角比例，竖版可按 `frameRepeatY` 标记的原图纵向区间交替镜像边纹。未标记的相框继续使用九宫格。替换插画时应重查两侧的接缝以及中央透明区

## 作品保存与找回

- 每个窗口按会话 ID 存储当前和上一份草稿。共享的 `draft-owners` 只记录最近写入顺序。支持 Web Locks 时，启动恢复和归档都会跳过活跃窗口。无法判断窗口状态时先归档，同时保留五分钟内编辑过的草稿槽位，后续启动再清理
- 画夹条目和列表索引在同一 IndexedDB 事务中更新。自动归档时，上一份副本单独保存在 `drafts`，主副本无法打开时才读取。兼容旧的 `current`、`previous` 和原有五段录像格式
- 新建画纸前先完成备份。空白纸上的「找回」引用该备份 ID，连续新建不会改指向。新画作产生编辑后由常规撤销历史接管，备份仍可从画夹打开
- 录像仍共享五个槽位。版本冲突时停止自动写入，退出前可回到录像面板导出。画作和录像分别确认，清理操作只处理本窗口写入的内容
- `.luoyex` 文件只包含工程对象。旧 Android 客户端写出的退出消息在文件导入入口拆封，再走同一套工程格式、图层和图片校验

## 打包约束

- `tools/bundle.mjs` 从 `src/platform/app.js` 开始，递归解析单行、无别名的相对路径具名导入。每个模块按依赖顺序输出一次，循环依赖会中断构建
- 各模块拼进同一个 IIFE，顶层函数和常量不能重名。新增模块后运行 `tests/bundle-collision.test.js` 和打包测试
- `npm run build` 生成网站资源并保留可选的统计脚本。macOS、Windows、Android 和 iOS 均使用 `tools/build-client.mjs`，在构建期移除统计脚本
- `tools/assets/runtime-assets.mjs` 从素材索引收集正图、缩略图、动画帧和魔法袋分组，另加两张笔触纸纹。按路径去重后直接复制，缺失文件会中断构建
- `tools/build-docker.mjs` 在 Docker 构建目录中组装在线版和离线版。同一路径且字节完全相同的文件使用硬链接，单次 COPY 保留链接关系。两个入口和离线预缓存清单独立生成，发布后不要就地改写共享文件

## 测试层次

| 层 | 位置 | 说明 |
| --- | --- | --- |
| 单元与行为测试 | `tests/*.test.js`（`npm test`） | 直接执行引擎、自动保存、关闭和工具切换逻辑，静态断言覆盖界面与平台接线 |
| IndexedDB 兼容性 | `tests/storage.html` | 在隔离的临时数据库中验证多窗口、版本升级、回退副本和录像冲突 |
| 浏览器验收 | `tests/*.html` + `tools/browser-acceptance.mjs` | 真实浏览器里驱动打包产物与源码两套路径 |
| 模拟画布 | `tests/helpers/canvas-double.js` | node 侧构造引擎的共享器具；animation-editor 的像素传递模拟是刻意独立的另一套 |

## DOM 契约

- 工具按钮保持"全部在 DOM、按页 hidden"的形态（`#tool-page` 循环翻页，
  每页 7 个）；`tests/layout.js` 的翻页断言按"翻到可见"而非"存在与否"。
- 图库与工具的穿插状态由 `body.library-open` / `dataset.librarySurface`
  / `dataset.classicTool` 驱动，`#library-groups` 在左侧栏与图库间移动。
  新工具要同时过 `checkParameterConsistency` 与 `checkToolGalleryInterleave`。
- 参数架共享控件的字号统一走
  `clamp(14px, 16px×--u, 17px)`；窄容器（≤640px）下降级为 16px，且
  数值输出不得换行到第二行（会越过固定行高与下一行控件重叠）。

## 已知的历史包袱（有意保留）

- `src/ui/recording.js` 与 `src/ui/recorder-ui.js`：绘画录像的录制、恢复和回放，
  兼容边界由录像格式校验守护。
- `public/classic.css` 与 `styles.css` 的基础层：旧外壳样式，playroom/
  tool-shelf 在其上覆盖。
