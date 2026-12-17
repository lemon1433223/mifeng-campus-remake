# 本地课表

一个移动端优先的课程表项目，使用原生 HTML、CSS 和 JavaScript 实现，可在浏览器中预览，也可以通过轻量的 Android WebView 壳打包安装。解压后即可用虚构课表示例体验，不需要注册、登录或连接任何第三方课表服务。

## 功能

- 按周显示七天课表，支持左右滑动跟手切周、边界回弹、下拉重新读取本地课表。
- 点击课程可查看节次、上课周、教室和教师。设置首页和子页统一从右侧滑入，返回时向右滑出。
- 支持主题色、深浅模式、课程配色、壁纸、卡片样式、校历校准和应用内课前提醒。
- 配置备份用于保存外观等个性设置，不是课表导入入口。提醒只在应用前台生效。

## 浏览器预览

解压后，在包含本文件的目录运行（需 Python 3）：

```bash
python -m http.server 8000 --bind 127.0.0.1 --directory www
```

打开 [http://127.0.0.1:8000/](http://127.0.0.1:8000/)。如果系统使用 `python3` 命令，请将命令里的 `python` 替换为 `python3`。请勿双击 `index.html`：浏览器的 `file://` 模式通常不允许页面按模块和同源文件加载。

## 自定义课表

编辑 `www/schedule.json`，删除 `demo` 字段或设为 `false`，用自己的数据替换 `courses`。浏览器中点刷新即可重新读取文件；Android 版修改内置文件后需重新构建。不需要任何学校或账号字段。

| 字段 | 含义 |
| --- | --- |
| `semester` | 可选，格式 `YYYY-YYYY-1` 或 `YYYY-YYYY-2`；缺省按当前日期估算学期。 |
| `semester_start` | 可选，第一周的周日，格式 `YYYY-MM-DD`。也可以在“设置 → 学期与校历”手动校准。示例模式默认把本周作为第一周。 |
| `courses` | 课程数组。`[]` 表示空课表。 |
| `course_name` | 课程名称，必填。 |
| `weekday` | 整数 `1` 至 `7`，对应周一至周日。界面以周日为第一列。 |
| `start_period` / `end_period` | 小节编号，从 `1` 至 `16`；结束节缺省为起始节，网格按每两小节合为一行。 |
| `weeks_list` | 上课周次的整数数组，至少一项；每项在 `1` 至 `30` 之间。 |
| `classroom` / `teacher` | 可选文本。 |

课时高亮与提醒默认使用 `www/js/progress.js` 中的示例作息（第 1–10 小节），请按实际起止时间修改；如需第 11–16 节的提醒，也在其中补充对应时段。

## Android 构建

准备 JDK 17、Python 3、Bash（Windows 可用 Git Bash）、Android SDK Platform 34 和 Build Tools 34.0.0。设置 `JAVA_HOME`（或将 JDK 加入 `PATH`）与 `ANDROID_SDK_ROOT`（也接受 `ANDROID_HOME`），然后从项目根目录运行：

```bash
bash android/build.sh
```

SDK 若不是标准目录布局，可以分别通过 `ANDROID_BUILD_TOOLS_DIR` 和 `ANDROID_PLATFORM_JAR` 指定 Build Tools 目录和 `android.jar`。产物是 `dist/timetable-unsigned.apk`，支持 Android 7.0（API 24）及以上。它**未签名，不能直接安装**；安装前请在项目目录外自备签名密钥，用 SDK 的 `apksigner sign` 签名，再用 `apksigner verify` 校验。签名文件和口令不应放入源码目录。部分动画与特效会随系统 WebView 能力降级；如 WebView 不支持文件选择或下载，可用复制、粘贴 JSON 的方式备份外观。

## 目录结构

```text
www/
├── index.html、style.css    页面入口、主题和动画
├── schedule.json            虚构课表示例及本地数据入口
└── js/                      数据校验、手势、校历、存储和设置
android/
├── AndroidManifest.xml      Android 配置与通用应用包名
├── src/、res/               WebView 壳及资源
└── build.sh                 无 Gradle 的打包脚本
```

## 隐私与分发

页面只读取同源的 `schedule.json`；Android 版从应用内置资源读取，不申请网络权限。课表缓存和个性设置留在设备上，源码不包含真实课表、个人配置或签名密钥。分享源码时请使用虚构示例；如对外发布，请先确认原界面与素材的授权范围。
