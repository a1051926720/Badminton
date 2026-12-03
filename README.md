# 四季挥羽 Android v2.8

原版单文件 HTML 使用 Android WebView 加载，保留布局、脚本、人员管理和球馆场景。HTML 的 SHA-256 记录在 `verification/html.sha256`。

- Android 6.0 及以上；建议使用更新后的 Android System WebView。
- 页面随 APK 内置；Gitee 登录、归档和同步需要网络。
- 支持复制明细、本地设置保存、全屏球馆和横屏；不申请存储、通讯录等权限。
- 包名 `com.sijihuoyu.app`，版本 `2.8`，versionCode `28000`；沿用 v2.0 正式签名。
- 正式 APK 采用独立签名，签名材料只保存在 GitHub Actions Secrets 和本机私有构建资料中。
- 普通、圆形、自适应启动图标及启动画面均使用选定的四季强化版 `07_四季光环.png`，仅缩放与留白，保留白底和完整图案。

GitHub Actions 编译正式 APK，并核验签名证书、版本、包名、内置 HTML 及全部 13 个 PNG 图标资源的完整性；图标掩膜安全区检查记录在 `verification/icon-resources.json`。

单个 Android 15 手机视口运行离线启动检查，捕获整屏及页面截图，并与相同视口的本地 HTML 比较布局。启动前阻断模拟器应用 UID 段的网络出站，浏览器参考仅允许本地资源。本次不运行多视口全功能矩阵或 Gitee 数据写入；实体设备未测试。

需要的 Actions Secrets：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`。JDK、Gradle 和 Android SDK 均只在云端安装。
