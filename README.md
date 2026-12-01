# 四季挥羽 Android v2.0

原版单文件 HTML 使用 Android WebView 加载，保留布局、脚本、人员管理和球馆场景。HTML 的 SHA-256 记录在 `verification/html.sha256`。

- Android 6.0 及以上；建议使用更新后的 Android System WebView。
- 页面随 APK 内置；Gitee 登录、归档和同步需要网络。
- 支持复制明细、本地设置保存、全屏球馆和横屏；不申请存储、通讯录等权限。
- 包名 `com.sijihuoyu.app`，版本 `2.0`，versionCode `20000`。
- 正式 APK 采用独立签名，签名材料只保存在 GitHub Actions Secrets 和本机私有构建资料中。

GitHub Actions 完成编译、签名核验、Android 模拟器安装测试、HTML/Android 布局对照，并上传 APK 与测试截图。测试使用独立虚拟数据，不写入真实 Gitee 记录。

需要的 Actions Secrets：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`。JDK、Gradle 和 Android SDK 均只在云端安装。
