# 位置同步

网页、Android 和 Windows 使用同一个位置服务和邀请空间。每台设备都可以查看本空间内各设备的最后位置和近 12 小时轨迹。

## 使用方法

1. 在网页点击「连接设备」→「创建空间」。打开「空间邀请」，复制邀请代码。
2. 安装 Android APK（参见下文「验证和重新打包」）。在 Windows x64 上完整解压 [Windows 客户端](release/PositionSync-Windows-x64.zip)，再运行 `PositionSync.exe`。Windows 客户端使用 Microsoft Edge WebView2 Runtime。
3. 三端访问同一个服务器。点击「连接设备」→「加入空间」，粘贴同一个邀请代码。设备加入后即可查看。只有需要上报位置的设备才要填写名称、点击「开始共享」并授予定位权限。
4. 点击设备名称定位到地图位置。点击「显示轨迹」切换最近 12 小时的轨迹，「全部定位」可同时查看所有设备。

应用默认服务器为 [私有网页](https://position-sync-mwinpk6d.lingchicita2006.chatgpt.site)。私有站点要求具有站点访问权的 ChatGPT 登录，然后才使用空间邀请代码。Android 通过浏览器的站点会话打开地图。Windows 内置 WebView2，如果登录需要系统浏览器，可用窗口顶部「在浏览器打开」。自建服务可在两个应用的「服务器」设置中修改地址。

## 定位与记录

- 只在应用页面位于前台且启用共享时尝试定位。首次开启会立即尝试，之后每分钟尝试一次。后台、最小化、关机、断网和定位失败期间会显示最后一次成功上传的位置，地图会标明时间。
- 轨迹只显示最近 12 小时成功上传的采样点。间隔超过 150 秒的轨迹分段显示。即使所有历史点都到期，每台设备仍会保留一个最后位置。
- 暂停或退出当前设备会停止新的采样。已经上传的最后位置仍保存在空间中。持有邀请代码的用户可以查看位置，请仅向信任的人提供代码。
- 地图底图来自 CARTO 或 OpenStreetMap，需要网络才能加载。底图服务会收到视图对应的瓦片请求。底图加载失败时，已有坐标和轨迹仍可显示。

## 自建同一服务

需要 Node.js 24 或更新版本，启动无需安装 npm 依赖。

```powershell
node server.mjs
```

本机地址是 `http://127.0.0.1:8787`，Windows 默认数据库位于 `%LOCALAPPDATA%/PositionSyncService/positions.sqlite`。其他平台默认为 `data/positions.sqlite`。进程启动时清理过期历史，运行中每分钟清理。浏览器与 Windows 客户端都可用本机地址测试。

跨设备使用时，把这个服务放在所有设备都可以访问的 HTTPS 域名下。以下是用 HTTPS 反向代理转发到本机 8787 端口的示例。

```powershell
$env:PUBLIC_ORIGIN = 'https://location.example.com'
node server.mjs
```

```caddyfile
location.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

将示例域名换成真实域名，使其指向运行反向代理的机器。也可通过 `TLS_CERT` 和 `TLS_KEY` 传入受信任的 PEM 证书及私钥，让服务直接监听 HTTPS。可通过 `HOST`、`PORT` 和 `POSITION_DB` 修改监听地址、端口和数据库位置。如果启用 `PUBLIC_ORIGIN`，请填写形如 `https://location.example.com` 的完整源地址。

SQLite 版和托管版的数据库独立。需要互查的设备必须连接同一个服务地址及邀请空间。

## 验证和重新打包

- `node scripts/verify-api.mjs` 验证三种设备类型、空间隔离、服务器重启和过期记录。
- Android 使用 JDK 17、Android SDK Platform 35、Build Tools 35.0.1 执行 `scripts/build-android.ps1`。本机签名密钥保存在当前用户的 LocalAppData 下，重新安装更新时使用同一密钥签名。
- Windows 从已解压的 WebView2 SDK NuGet 包获取 DLL，执行 `scripts/build-windows.ps1`。压缩包包含运行所需的客户端 DLL。

## 开源许可

本项目有权授权的原创源代码采用 [MIT 许可证](LICENSE)。`web/vendor/` 中的 Leaflet 代码和素材沿用 [BSD 2-Clause 许可证](web/vendor/LICENSE)。
