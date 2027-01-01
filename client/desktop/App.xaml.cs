using System.Threading;
using System.Windows;

namespace LocalPilot.Desktop;

public partial class App : System.Windows.Application
{
    private Mutex? mutex;
    private bool ownsMutex;

    protected override void OnStartup(StartupEventArgs e)
    {
        mutex = new Mutex(true, "LocalPilot.Desktop.SingleInstance", out var created);
        if (!created) { System.Windows.MessageBox.Show("LocalPilot is already running.", "LocalPilot", MessageBoxButton.OK, MessageBoxImage.Information); Shutdown(); return; }
        ownsMutex = true;
        base.OnStartup(e);
        var window = new MainWindow();
        MainWindow = window;
        window.Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        if (ownsMutex) mutex?.ReleaseMutex();
        mutex?.Dispose();
        base.OnExit(e);
    }
}