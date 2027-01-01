using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Text.Json;
using System.Windows;
using System.Windows.Threading;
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
    private readonly DispatcherTimer requestWatcher = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly HashSet<string> knownPending = [];
    private bool hasPendingSnapshot;
    private bool checkingPending;
    private bool exiting;

    private string clientDirectory = "";

    public MainWindow()
    {
        InitializeComponent();
        clientDirectory = ResolveClientDirectory();
        SetupTray();
        Loaded += async (_, _) =>
        {
            await StartAsync();
            requestWatcher.Tick += async (_, _) => await CheckPendingRequestsAsync();
            requestWatcher.Start();
        };
        Closing += HandleClosing;
        // A maximized window overhangs the screen by the resize frame (about 8 units), so inset the content to match.
        StateChanged += (_, _) => RootGrid.Margin = new Thickness(WindowState == WindowState.Maximized ? 8 : 4);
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

        requestWatcher.Stop();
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
        // Read the embedded copy so startup does not depend on the installer shipping a loose icon file.
        using var iconStream = System.Windows.Application.GetResourceStream(new Uri("pack://application:,,,/icon.ico")).Stream;
        tray = new NotifyIcon { Text = "LocalPilot", Icon = new System.Drawing.Icon(iconStream), Visible = true };
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open LocalPilot", null, (_, _) => ShowWindow());
        var startup = new ToolStripMenuItem("Start with Windows") { CheckOnClick = true, Checked = IsStartupEnabled() };
        startup.Click += (_, _) => ToggleStartup();
        menu.Items.Add(startup);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, _) => ExitApplication());
        tray.ContextMenuStrip = menu;
        tray.MouseClick += (_, e) =>
        {
            if (e.Button == MouseButtons.Left) ShowWindow();
        };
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
            Browser.CoreWebView2.WebMessageReceived += (_, e) =>
            {
                try
                {
                    using var message = JsonDocument.Parse(e.WebMessageAsJson);
                    var root = message.RootElement;
                    if (!root.TryGetProperty("type", out var type) || type.GetString() != "window-action") return;
                    if (!root.TryGetProperty("action", out var actionElement)) return;

                    switch (actionElement.GetString())
                    {
                        case "minimize":
                            WindowState = WindowState.Minimized;
                            break;
                        case "maximize":
                            WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                            break;
                        case "close":
                            Close();
                            break;
                    }
                }
                catch (JsonException ex) { Debug.WriteLine("[LocalPilot] Invalid window action: " + ex.Message); }
            };
            StateChanged += (_, _) => Browser.CoreWebView2?.PostWebMessageAsJson(
                $"{{\"type\":\"window-state\",\"maximized\":{(WindowState == WindowState.Maximized).ToString().ToLowerInvariant()}}}");
            Browser.CoreWebView2.Settings.AreDevToolsEnabled = false;
            Browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            // Lets CSS "app-region: drag" in the panel move the window; must be set before navigating.
            Browser.CoreWebView2.Settings.IsNonClientRegionSupportEnabled = true;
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

    private async Task CheckPendingRequestsAsync()
    {
        if (checkingPending || exiting) return;
        checkingPending = true;
        try
        {
            var pending = new HashSet<string>();
            using (var relayDoc = JsonDocument.Parse(await http.GetStringAsync($"http://127.0.0.1:{PanelPort}/api/relay")))
            {
                if (relayDoc.RootElement.TryGetProperty("approvals", out var approvals) && approvals.ValueKind == JsonValueKind.Array)
                    foreach (var item in approvals.EnumerateArray())
                        if (item.TryGetProperty("id", out var id)) pending.Add("oauth:" + id.GetString());
            }

            using (var stateDoc = JsonDocument.Parse(await http.GetStringAsync($"http://127.0.0.1:{PanelPort}/api/state")))
            {
                foreach (var key in new[] { "changes", "commands" })
                {
                    if (!stateDoc.RootElement.TryGetProperty(key, out var items) || items.ValueKind != JsonValueKind.Array) continue;
                    foreach (var item in items.EnumerateArray())
                    {
                        if (!item.TryGetProperty("id", out var id) || !item.TryGetProperty("status", out var status)) continue;
                        var value = status.GetString();
                        if (value == "pending") pending.Add(key + ":" + id.GetString());
                    }
                }
            }

            if (!hasPendingSnapshot)
            {
                knownPending.UnionWith(pending);
                hasPendingSnapshot = true;
                return;
            }

            if (pending.Any(id => !knownPending.Contains(id)))
            {
                tray?.ShowBalloonTip(2500, "LocalPilot", "A connection or approval request is waiting for your review.", ToolTipIcon.Info);
                RestoreFromTray();
            }

            knownPending.Clear();
            knownPending.UnionWith(pending);
        }
        catch (Exception ex) { Debug.WriteLine("[LocalPilot] Pending request check: " + ex.Message); }
        finally { checkingPending = false; }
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