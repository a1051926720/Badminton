# 四季挥羽 Android v2.6

原版单文件 HTML 使用 Android WebView 加载，保留布局、脚本、人员管理和球馆场景。HTML 的 SHA-256 记录在 `verification/html.sha256`。

- Android 6.0 及以上；建议使用更新后的 Android System WebView。
- 页面随 APK 内置；Gitee 登录、归档和同步需要网络。
- 支持复制明细、本地设置保存、全屏球馆和横屏；不申请存储、通讯录等权限。
- 包名 `com.sijihuoyu.app`，版本 `2.6`，versionCode `26000`；沿用 v2.0 正式签名。
- 正式 APK 采用独立签名，签名材料只保存在 GitHub Actions Secrets 和本机私有构建资料中。

GitHub Actions 仅编译正式 APK，并核验签名证书、版本、包名和内置 HTML 完整性。本次不运行模拟器、安装、布局对照、业务测试或 Gitee 数据写入；历史验证脚本保留。

需要的 Actions Secrets：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`。JDK、Gradle 和 Android SDK 均只在云端安装。
