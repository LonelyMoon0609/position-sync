# 位置同步

在网页、Android 和 Windows 之间共享设备位置。同一空间里的设备可以在地图上查看彼此最近一次上传的位置，以及过去 12 小时的轨迹。只想查看地图的设备也可以加入空间。

## 快速开始

1. 下载仓库源码并在仓库目录打开终端。需要 Node.js 24 或更新版本，无需安装 npm 依赖。
2. 运行 `node server.mjs`，然后在浏览器打开 `http://127.0.0.1:8787`。
3. 点击「连接设备」→「创建空间」，再打开「空间邀请」复制邀请代码。可以用同一浏览器的无痕窗口测试另一台设备加入。

跨设备使用时，请按下文[部署自建服务](#部署自建服务)，或使用已有访问权限的默认站点。

## 加入空间并共享位置

1. 让所有设备打开同一个服务地址。在 Android 或 Windows 客户端里，可以通过顶部的「服务器」修改地址。
2. 选择「连接设备」→「加入空间」，粘贴同一个邀请代码。
3. 在要上传位置的设备上填写设备名称，点击「开始共享」，然后允许定位。
4. 点设备名称可在地图上定位该设备。「全部定位」会把地图缩放到能看到所有设备的范围，「显示轨迹」可切换轨迹显示。

客户端默认连接[项目的私有托管站点](https://position-sync-mwinpk6d.lingchicita2006.chatgpt.site)。使用该站点需要先登录有访问权限的 ChatGPT 账号，再使用空间邀请代码。Android 使用系统浏览器的站点会话打开地图。Windows 如需在系统浏览器登录，可点击「在浏览器打开」。

## 定位与数据保留

- 开启共享时会立即尝试定位，页面保持在前台时约每分钟尝试一次。页面退到后台、最小化、断网或定位失败时，地图仍会显示最近一次成功上传的位置和时间。
- 轨迹保留最近 12 小时内成功上传的点。两个点之间相隔超过 150 秒时，轨迹会分段显示。历史记录到期后，每台设备仍保留一个最后位置。
- 「暂停共享」或「退出此设备」都会停止上传新位置。已经上传的最后位置仍可在空间内查看，请只把邀请代码发给你信任的人。
- 地图底图使用 CARTO 或 OpenStreetMap，需要联网加载。底图服务会收到当前地图视野对应的瓦片请求。底图加载失败时，已同步的坐标和轨迹仍可显示。

## 部署自建服务

本机服务默认监听 `127.0.0.1:8787`。手机和其他电脑需要通过都能访问的 HTTPS 地址连接。下面以 Caddy 作为反向代理为例，将 `location.example.com` 换成指向代理服务器的真实域名。

启动位置服务。

```powershell
$env:PUBLIC_ORIGIN = 'https://location.example.com'
node server.mjs
```

配置 Caddy 将 HTTPS 请求转发到位置服务。

```caddyfile
location.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

| 环境变量 | 用途 |
| --- | --- |
| `PUBLIC_ORIGIN` | 外部访问的完整源地址，例如 `https://location.example.com`。 |
| `HOST`、`PORT` | 监听地址和端口，默认是 `127.0.0.1` 和 `8787`。 |
| `POSITION_DB` | SQLite 文件路径。Windows 默认保存到 `%LOCALAPPDATA%\PositionSyncService\positions.sqlite`，其他平台默认使用 `data/positions.sqlite`。 |
| `TLS_CERT`、`TLS_KEY` | 如果让 Node.js 服务直接提供 HTTPS，填写受信任的 PEM 证书和私钥文件路径。 |

服务启动时会清理过期轨迹，并在运行期间每分钟清理一次。自建 SQLite 服务与默认托管站点各用各的数据库。要在同一张地图上看到彼此的位置，各设备必须连接同一个服务并加入同一个空间。

## 从源码构建客户端

在 Windows PowerShell 里从仓库根目录运行以下命令，并把示例路径换成本机的实际路径。

### Android

准备 JDK 17、Android SDK Platform 35 和 Build Tools 35.0.1。参见 [Android 构建脚本](scripts/build-android.ps1)。

```powershell
.\scripts\build-android.ps1 -JavaHome 'C:\path\to\jdk-17' `
  -AndroidJar 'C:\path\to\Android\Sdk\platforms\android-35\android.jar' `
  -BuildTools 'C:\path\to\Android\Sdk\build-tools\35.0.1'
```

安装构建生成的 `release/PositionSync-Android.apk`。安装更新需要使用原签名密钥，默认密钥保存在 `%LOCALAPPDATA%\PositionSyncSigning`。

### Windows x64

准备解压后的 Microsoft WebView2 SDK NuGet 包。参见 [Windows 构建脚本](scripts/build-windows.ps1)。

```powershell
.\scripts\build-windows.ps1 -WebView2Package 'C:\path\to\unpacked-webview2-sdk'
```

完整解压构建生成的 `release/PositionSync-Windows-x64.zip`，再运行 `PositionSync.exe`。运行需要安装 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)。

## 验证服务

```powershell
node scripts/verify-api.mjs
```

脚本会启动使用临时 SQLite 数据库的本地服务，验证三种设备类型的上报、空间隔离、重启后的数据和过期轨迹清理。

## 开源许可

本项目有权授权的原创源代码采用 [MIT 许可证](LICENSE)。`web/vendor/` 中的 Leaflet 代码和素材沿用 [BSD 2-Clause 许可证](web/vendor/LICENSE)。
