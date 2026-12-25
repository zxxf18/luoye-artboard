# 落叶画板图标

2026-09-04，使用 Codex 内置 imagegen，根据用户提供的照片作卡通化。

2026-11-13，项目方确认该参考照片可用于商业改编和发行，确认范围包括应用图标、同角色的主题变体及 iPad 秋日启动插画。参考照片本身不随包分发。

采用版本：简化的二维儿童卡通，圆脸、椭圆眼睛、淡杏色与鼠尾草绿配色。保留举画笔、圆耳帽、衬衫背心和持纸的构图；按用户修正，不再要求保留真实人物面貌。拒绝最初半写实版本，避免恐怖谷。

源生成文件：exec-2d93e519-7b26-4aa6-ab71-77aefdca4689.png。
实际生成尺寸：1254×1254（非 2048；不把请求尺寸当成实际尺寸）。
app-icon.png 是原样复制的成品。AppIcon.icns / AppIcon.ico 是常规多尺寸平台图标格式转换，未重新绘画。

核心提示词：very cute simple flat 2D cartoon, huge round head, simple solid oval eyes, rosy cheeks, no realistic texture, no individually drawn teeth; original raised-brush composition; warm apricot and sage, no text.

后续尝试透明外角时，生成器实际返回 RGB 棋盘格而非 alpha，因此未采用。改成实色外角的生成请求被工具安全系统拒绝，没有继续绕过；目前采用上述成功生成的卡通成品。

## Windows 独立版本

在 v1.7.7 基础上使用 Codex 内置 imagegen 编辑原图，生成 Windows 专用方形版本。实际尺寸 1254×1254，RGB PNG；四角为浅杏色实底，并非透明图。首次透明版本返回了绘制的棋盘格，未采用。

- `app-icon-windows.png`：Windows 高清源图，来自 `exec-a3894fb0-c8d3-4e74-929b-881cf0efb6cc.png`。
- `AppIcon-Windows.ico`：由 `tools/build-windows-icon.ps1` 进行标准格式转换，包含 16、20、24、32、40、48、64、128、256 像素图层；Windows EXE、窗口与任务栏引用此文件，关于窗口使用对应 PNG。
- `app-icon.png`、`AppIcon.icns`：保留原 Mac 图标及构建引用。旧 `AppIcon.ico` 保留为历史转换文件，Windows 构建不再引用。

采用的最终提示词（内置工具，未使用 CLI）：

> Create a Windows application icon variant of this attached illustration. Keep the same cute cartoon child, raised paintbrush, rounded ear hat, paper, clothing, warm apricot and sage palette, stars and composition. Change the framing ONLY: a FULL BLEED SQUARE illustration with SOLID PALE APRICOT background extending all the way to all four corners and every outer edge. Absolutely NO rounded-square tile, NO black corners, NO black background, NO transparency, NO checkerboard, NO outer margin, NO border, NO drop shadow. The four corners must all be pale apricot matching the existing warm background. Keep the child and brush crisp and centered and use the full square canvas. No text, no watermark. Return a square high-resolution PNG.

## 画室主题

「秋」保留原版小画家和工具按钮。「魔法学院」以本项目原有的小画家插画为参考，用 Codex 内置 imagegen 绘制新装扮，再导出为 192 × 192 像素的 RGBA PNG。两份文件分别是 `themes/app-icon-academy.png` 和 `themes/app-icon-academy-windows.png`

9 套主题的[标题栏背景](scenes/)均为手写 SVG。「秋」的[小熊前景](scenes/autumn-cub.png)使用 Codex 内置 imagegen 根据用户提供的玩偶原照生成，按枫树背景的比例导出为 1152 × 256 像素的透明 PNG。原照未随应用分发

其余 8 套主题还配有手写 SVG [按钮装饰](buttons/)和[工具图案](../../src/ui/themed-icons.js)。这些插画与图案用于界面，不计入 795 项绘画素材

## 首次打开时的全身引导角色

2026-12-22，使用 Codex 内置 imagegen，以已有的 `web-app-icon-512.png` 卡通形象为参考绘制横指全身像，再以全身像为参考生成斜向上指的姿势。没有使用原始人物照片。两张透明插画属于界面资源，不加入 795 项素材清单

| 文件 | 用途 | 原始生成文件 | 随包尺寸 |
| --- | --- | --- | --- |
| `first-visit.webp` | 指向画笔、颜色和画纸 | `exec-bfe01192-7cf6-478d-888c-04dee6c8ce93.png` | 640 × 660 |
| `first-visit-up.webp` | 指向顶部的保存按钮 | `exec-c0a6c585-7a21-45b8-9570-7258e619a6d8.png` | 640 × 665 |

两张图均通过 `cwebp -q 93 -alpha_q 100 -resize 640 0` 转换，保留透明通道

<details>
<summary>生成提示词</summary>

横指

> Use case: identity-preserve. Image 1 is the reference for the exact cartoon mascot of the user's luoye artboard app. Create a single isolated full-body illustration of this same happy little child as the first-use tour guide. Retain the round peach face, small dark brown oval eyes, coral cheeks, few brown bangs, small open smile, black cap with two round bear ears, cream long-sleeved collared shirt, dark chocolate V-neck knitted vest with cream trim, little tie and brown backpack with golden buckle. Complete his outfit with matching dark shorts, ivory socks and warm brown round-toed shoes. Keep the very large head and small body of a charming chibi children's book character, bold dark brown outlines, flat warm colors, subtle clean shading and exceptional clarity at small size. Stand upright with both feet fully visible and slightly apart. Turn his face and gaze a little to the viewer's RIGHT. Extend one arm far out to the viewer's RIGHT at shoulder height to point with the same slim wooden artist's paintbrush, bristles at the far RIGHT edge pointing horizontally RIGHT, like a teacher's pointer. The brush should be nearly perfectly horizontal. His other hand holds a small cream sketchbook by his side. Show exactly one child, one brush, two natural hands. Isolated clean silhouette on true transparent alpha with a small even clear margin, entire figure including both ears, both feet and brush tip inside frame. No icon tile, background, floor, drop shadow, stars, extra objects, text, letters, speech bubble, frame, arrows or UI.

抬手

> Use case: identity-preserve. Image 1 is the edit target, our own cartoon child's full-body onboarding illustration. Produce ONLY a second pointing pose of the same original full-body cartoon guide. Keep the same proportions, same head and hat, same outfit and colors, same notebook, same shoes, same bold outlines and flat illustration style. The child must be standing upright on both feet. Change only the gesture of the brush arm and the direction he is looking: lift and extend that arm to point the paintbrush DIAGONALLY UP to the viewer's UPPER RIGHT at a 45 degree angle, looking toward its tip. The point of the bristles must be in the UPPER RIGHT corner of the artwork, slightly ABOVE the highest point of his bear-ear hat. Lots of distance between brush and face. Keep the entire figure including feet, hat, and brush tip fully inside the picture with a small clear margin. Single isolated mascot with a genuine transparent alpha channel. No text, no speech bubble, no background, no highlight, no floor, no shadow, no second person, no new objects.

</details>
