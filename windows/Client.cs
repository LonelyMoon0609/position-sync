using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Client : Form
{
    private const string DefaultServer = "https://position-sync-mwinpk6d.lingchicita2006.chatgpt.site";
    private readonly string stateFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PositionSync");
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
    private readonly Label status = new Label { Dock = DockStyle.Bottom, AutoSize = false, Height = 24, TextAlign = ContentAlignment.MiddleLeft };
    private Uri server;
    private bool windowActive;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Client());
    }

    private Client()
    {
        server = ReadServer();
        Text = "位置同步";
        Width = 1260;
        Height = 820;
        MinimumSize = new Size(400, 470);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Microsoft YaHei UI", 9F);

        var toolbar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden };
        toolbar.Items.Add("服务器", null, (sender, args) => EditServer());
        toolbar.Items.Add("刷新", null, (sender, args) => Navigate());
        toolbar.Items.Add("在浏览器打开", null, (sender, args) => OpenExternal(PageAddress()));
        Controls.Add(web);
        Controls.Add(status);
        Controls.Add(toolbar);
        status.Text = " 正在启动地图";
        Shown += Initialize;
        Activated += (sender, args) => { windowActive = true; SetForeground(); };
        Deactivate += (sender, args) => { windowActive = false; SetForeground(); };
        Resize += (sender, args) => SetForeground();
    }

    private string SettingsFile { get { return Path.Combine(stateFolder, "server.txt"); } }

    private Uri ReadServer()
    {
        try
        {
            if (File.Exists(SettingsFile))
            {
                var saved = ParseServer(File.ReadAllText(SettingsFile));
                if (saved != null) return saved;
            }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return new Uri(DefaultServer);
    }

    private static Uri ParseServer(string input)
    {
        Uri url;
        if (!Uri.TryCreate(input.Trim(), UriKind.Absolute, out url) ||
            (url.Scheme != Uri.UriSchemeHttps && !(url.Scheme == Uri.UriSchemeHttp && url.IsLoopback)) ||
            url.UserInfo.Length != 0 || url.AbsolutePath != "/" || url.Query.Length != 0 || url.Fragment.Length != 0)
        {
            return null;
        }
        return new Uri(url.GetLeftPart(UriPartial.Authority));
    }

    private Uri PageAddress()
    {
        return new Uri(server, "/?client=windows");
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(stateFolder, "WebView"));
            await web.EnsureCoreWebView2Async(environment);
            var core = web.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.PermissionRequested += (s, e) =>
            {
                if (e.PermissionKind == CoreWebView2PermissionKind.Geolocation && !SameOrigin(e.Uri))
                {
                    e.State = CoreWebView2PermissionState.Deny;
                    e.SavesInProfile = false;
                }
            };
            core.NavigationStarting += (s, e) =>
            {
                Uri target;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out target)) { e.Cancel = true; return; }
                if (!SameOrigin(e.Uri) && !IsLoginHost(target))
                {
                    e.Cancel = true;
                    if (e.IsUserInitiated) OpenExternal(target);
                }
            };
            core.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                Uri target;
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out target)) OpenExternal(target);
            };
            core.NavigationCompleted += (s, e) =>
            {
                status.Text = e.IsSuccess ? " " + server.Host : " 连接失败 · 可检查服务器地址或在浏览器打开";
                SetForeground();
            };
            Navigate();
        }
        catch (Exception)
        {
            status.Text = " 无法启动 WebView2 · 可使用「在浏览器打开」";
        }
    }

    private bool SameOrigin(string input)
    {
        Uri url;
        return Uri.TryCreate(input, UriKind.Absolute, out url) &&
            url.GetLeftPart(UriPartial.Authority).Equals(server.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);
    }

    private bool IsLoginHost(Uri target)
    {
        return server.Host.EndsWith(".chatgpt.site", StringComparison.OrdinalIgnoreCase) &&
            target.Scheme == Uri.UriSchemeHttps &&
            (target.Host == "chatgpt.com" || target.Host.EndsWith(".chatgpt.com", StringComparison.OrdinalIgnoreCase) ||
             target.Host.EndsWith(".openai.com", StringComparison.OrdinalIgnoreCase) ||
             target.Host == "accounts.google.com" || target.Host == "login.microsoftonline.com" || target.Host == "appleid.apple.com");
    }

    private async void SetForeground()
    {
        if (web.IsDisposed || web.CoreWebView2 == null || web.Source == null || !SameOrigin(web.Source.AbsoluteUri)) return;
        bool active = windowActive && WindowState != FormWindowState.Minimized;
        try
        {
            await web.ExecuteScriptAsync("window.positionSyncForeground = " + (active ? "true" : "false") +
                ";document.dispatchEvent(new Event('position-sync-foreground'));");
        }
        catch (InvalidOperationException) { }
        catch (System.Runtime.InteropServices.COMException) { }
    }

    private void Navigate()
    {
        if (web.CoreWebView2 == null) return;
        status.Text = " 正在连接 " + server.Host;
        web.Source = PageAddress();
    }

    private void OpenExternal(Uri url)
    {
        if (url.Scheme != Uri.UriSchemeHttps && !(url.Scheme == Uri.UriSchemeHttp && url.IsLoopback)) return;
        try { Process.Start(new ProcessStartInfo { FileName = url.AbsoluteUri, UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { status.Text = " 无法打开默认浏览器"; }
    }

    private void EditServer()
    {
        using (var dialog = new Form())
        {
            dialog.Text = "服务器地址";
            dialog.ClientSize = new Size(510, 116);
            dialog.StartPosition = FormStartPosition.CenterParent;
            dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
            dialog.MaximizeBox = dialog.MinimizeBox = false;
            dialog.Font = Font;
            var location = new TextBox { Left = 13, Top = 15, Width = 483, Text = server.GetLeftPart(UriPartial.Authority) };
            var save = new Button { Text = "保存", Width = 84, Left = 322, Top = 61 };
            var cancel = new Button { Text = "取消", Width = 84, Left = 413, Top = 61, DialogResult = DialogResult.Cancel };
            save.Click += (sender, args) =>
            {
                var next = ParseServer(location.Text);
                if (next == null)
                {
                    MessageBox.Show(dialog, "请输入服务器的 HTTPS 地址。本机测试也可以使用 http://127.0.0.1:8787。", "地址无效");
                    return;
                }
                try
                {
                    Directory.CreateDirectory(stateFolder);
                    File.WriteAllText(SettingsFile, next.GetLeftPart(UriPartial.Authority));
                    server = next;
                    dialog.DialogResult = DialogResult.OK;
                }
                catch (IOException)
                {
                    MessageBox.Show(dialog, "无法保存服务器地址。", "保存失败");
                }
                catch (UnauthorizedAccessException)
                {
                    MessageBox.Show(dialog, "无法访问应用设置目录。", "保存失败");
                }
            };
            dialog.Controls.AddRange(new Control[] { location, save, cancel });
            dialog.AcceptButton = save;
            dialog.CancelButton = cancel;
            if (dialog.ShowDialog(this) == DialogResult.OK) Navigate();
        }
    }
}

