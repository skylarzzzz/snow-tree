# 雪夜圣诞树 / Snow Tree

在雪地里画几个圈，看光粒子沿螺旋长成一棵圣诞树。这是一个用 Three.js 做的浏览器互动作品，可以亲手种树、让雪落下来，也可以让七款预设树形轮流登场。

**[在线试玩 ↗](https://skylarzzzz.github.io/snow-tree/)**

[![雪夜中亮起的光粒子圣诞树](docs/preview/overview.webp)](https://skylarzzzz.github.io/snow-tree/)

| 画圈种树 | 雪花和礼物 |
| --- | --- |
| ![画圈时光粒子从下往上长成圣诞树](docs/preview/tree-interaction.gif) | ![雪花飘落，礼物盒落到树下](docs/preview/tree-snow.gif) |

## 玩法

- 选择「自己动手画」，按住鼠标在画面上画圈，触屏上也可以直接画。点画圈卡片可以让树自动长出来。
- 按住 `S` 或点雪花卡片下雪。轻点画面、按空格键或点礼物卡片，都能让礼物盒落到树下。
- 用底部色板切换冰蓝螺旋、香槟金、极光等七款树形。点骰子生成随机树形，分享带 `#seed=...` 的网址即可重现这棵树。
- 点「自动播放」依次展示长树、落雪和礼物，再切换下一棵。顶部按钮可以停止播放、重新种树或进入全屏。

## 本地运行

仓库已附带网页所需的 Three.js 和字体。安装 Python 3 后，在项目目录运行以下命令。

```sh
python serve.py
```

用支持 WebGL 2 的浏览器[打开本地预览](http://127.0.0.1:5179/)。Windows 也可运行 `py -3 serve.py`，macOS 和 Linux 也可运行 `python3 serve.py`。如果 5179 端口被占用，运行 `python serve.py 5180` 后访问对应端口。

如需重装依赖，可在装有 Node.js 的环境运行 `npm ci`。

## 源码导览

树形、雪花和光效由代码实时生成，交互由浏览器中的画圈检测驱动。

| 想改什么 | 从哪里开始 |
| --- | --- |
| 页面文案、祝福语 | `index.html` |
| 树形预设、配色 | `src/presets.js` |
| 光粒子的分布和生长 | `src/tree.js` |
| 交互和自动播放 | `src/main.js` |
| 画圈检测 | `src/circle-detector.js` |
| 雪花、礼物和场景 | `src/snow.js`、`src/gifts.js`、`src/world.js` |
| 字体、布局和界面样式 | `src/style.css` |

## 用 Agent 修改

把项目目录作为编程 Agent 的工作区，让它先读本页并运行项目。例如，可以请它把默认树改成蓝紫配色，把祝福语改成「愿你今年也闪闪发光」，再验证画圈、自动播放、下雪、投放礼物和切换树形。

依赖的授权文件见 [Three.js](node_modules/three/LICENSE) 和 [Cormorant Garamond](node_modules/@fontsource/cormorant-garamond/LICENSE)。
