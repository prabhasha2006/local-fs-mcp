using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Windows;
using System.Windows.Forms;
using MessageBox = System.Windows.MessageBox;

namespace LocalPilot.Desktop;

public partial class MainWindow : Window
{
    private const int PanelPort = 8789;
    private const int McpPort = 8797;
    private readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(1) };
    private Process? node;
    private NotifyIcon? tray;
    private bool exiting;

    private string clientDirectory = "";

    public MainWindow()
    {
        InitializeComponent();
        clientDirectory = ResolveClientDirectory();
        SetupTray();
        Loaded += async (_, _) => await StartAsync();
        Closing += HandleClosing;
    }

    private static string ResolveClientDirectory()
    {
        var explicitPath = Environment.GetEnvironmentVariable("LOCALPILOT_CLIENT_DIR");
        if (!string.IsNullOrWhiteSpace(explicitPath) && Directory.Exists(explicitPath)) return Path.GetFullPath(explicitPath);
        var besideApp = Path.Combine(AppContext.BaseDirectory, "client");
        if (Directory.Exists(besideApp)) return besideApp;
        var fromSource = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", ".."));
        if (File.Exists(Path.Combine(fromSource, "package.json"))) return fromSource;
        return AppContext.BaseDirectory;
    }

    private void HandleClosing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (!exiting)
        {
            e.Cancel = true;
            HideToTray();
            return;
        }

        StopNode();
        if (tray is not null)
        {
            tray.Visible = false;
            tray.Dispose();
            tray = null;
        }
    }
    private void SetupTray()
    {
        tray = new NotifyIcon { Text = "LocalPilot", Icon = new System.Drawing.Icon(Path.Combine(AppContext.BaseDirectory, "icon.ico")), Visible = true };
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open LocalPilot", null, (_, _) => ShowWindow());
        var startup = new ToolStripMenuItem("Start with Windows") { CheckOnClick = true, Checked = IsStartupEnabled() };
        startup.Click += (_, _) => ToggleStartup();
        menu.Items.Add(startup);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, _) => ExitApplication());
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_, _) => ShowWindow();
    }

    private async Task StartAsync()
    {
        try
        {
            if (!await IsPanelReady())
            {
                StartNode();
                LoadingText.Text = "Waiting for LocalPilot...";
                var ready = false;
                for (var i = 0; i < 60; i++)
                {
                    if (node?.HasExited == true) throw new InvalidOperationException("LocalPilot backend stopped unexpectedly.");
                    if (await IsPanelReady()) { ready = true; break; }
                    await Task.Delay(500);
                }
                if (!ready) throw new TimeoutException("LocalPilot did not start on port 8788.");
            }

            var userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LocalPilot", "WebView2");
            Directory.CreateDirectory(userData);
            await Browser.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, userData));
            Browser.CoreWebView2.Settings.AreDevToolsEnabled = false;
            Browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            Browser.Source = new Uri($"http://127.0.0.1:{PanelPort}/");
            Loading.Visibility = Visibility.Collapsed;
        }
        catch (Exception ex)
        {
            LoadingText.Text = ex.Message;
            MessageBox.Show(this, ex.Message, "LocalPilot startup error", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void StartNode()
    {
        var runtime = Path.Combine(AppContext.BaseDirectory, "runtime", "node.exe");
        if (!File.Exists(runtime)) runtime = "node";
        var entry = Path.Combine(clientDirectory, "dist", "index.js");
        if (!File.Exists(entry)) throw new FileNotFoundException("LocalPilot backend was not found.", entry);

var start = new ProcessStartInfo(runtime)
        {
            WorkingDirectory = clientDirectory, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.ArgumentList.Add(entry);
        start.Environment["LOCALPILOT_DESKTOP"] = "1";
        start.Environment["PANEL_PORT"] = PanelPort.ToString();
        start.Environment["MCP_PORT"] = McpPort.ToString();
        node = new Process { StartInfo = start, EnableRaisingEvents = true };
        node.OutputDataReceived += (_, e) => { if (e.Data != null) Debug.WriteLine("[LocalPilot] " + e.Data); };
        node.ErrorDataReceived += (_, e) => { if (e.Data != null) Debug.WriteLine("[LocalPilot] " + e.Data); };
        node.Start();
        node.BeginOutputReadLine();
        node.BeginErrorReadLine();
    }

    private async Task<bool> IsPanelReady()
    {
        try { using var response = await http.GetAsync($"http://127.0.0.1:{PanelPort}/"); return response.IsSuccessStatusCode; }
        catch { return false; }
    }

    private void HideToTray()
    {
        if (tray is not null) tray.Visible = true;
        Hide();
        tray?.ShowBalloonTip(1200, "LocalPilot", "LocalPilot is still running in the system tray.", ToolTipIcon.Info);
    }

    public void RestoreFromTray()
    {
        if (tray is not null) tray.Visible = true;
        ShowWindow();
    }

    private void ShowWindow() { Show(); WindowState = WindowState.Normal; Activate(); }

    private bool IsStartupEnabled()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
        return key?.GetValue("LocalPilot") is not null;
    }

    private void ToggleStartup()
    {
        const string runKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        using var key = Registry.CurrentUser.OpenSubKey(runKey, true) ?? Registry.CurrentUser.CreateSubKey(runKey);
        var exe = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "LocalPilot.Desktop.exe");
        if (key.GetValue("LocalPilot") is null) key.SetValue("LocalPilot", "\"" + exe + "\"");
        else key.DeleteValue("LocalPilot", false);
    }

    private void ExitApplication() { exiting = true; Close(); }

    private void StopNode()
    {
        try
        {
            if (node is { HasExited: false })
            {
                node.StandardInput.WriteLine("exit");
                node.StandardInput.Flush();
                if (!node.WaitForExit(3000)) node.Kill(true);
            }
        }
        catch (Exception ex) { Debug.WriteLine(ex); }
        node?.Dispose();
        node = null;
    }
}