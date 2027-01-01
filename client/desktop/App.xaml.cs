using System.Threading;
using System.Windows;

namespace LocalPilot.Desktop;

public partial class App : System.Windows.Application
{
    private const string MutexName = "LocalPilot.Desktop.SingleInstance";
    private const string RestoreEventName = "LocalPilot.Desktop.RestoreWindow";
    private Mutex? mutex;
    private EventWaitHandle? restoreEvent;
    private RegisteredWaitHandle? restoreWait;
    private bool ownsMutex;

    protected override void OnStartup(StartupEventArgs e)
    {
        mutex = new Mutex(true, MutexName, out var created);
        if (!created)
        {
            try { using var signal = EventWaitHandle.OpenExisting(RestoreEventName); signal.Set(); }
            catch (WaitHandleCannotBeOpenedException) { }
            Shutdown();
            return;
        }

        ownsMutex = true;
        restoreEvent = new EventWaitHandle(false, EventResetMode.AutoReset, RestoreEventName);
        base.OnStartup(e);
        var window = new MainWindow();
        MainWindow = window;
        window.Show();
        restoreWait = ThreadPool.RegisterWaitForSingleObject(restoreEvent, (_, _) =>
        {
            Dispatcher.BeginInvoke(() =>
            {
                if (MainWindow is MainWindow mainWindow) mainWindow.RestoreFromTray();
            });
        }, null, Timeout.Infinite, false);
    }

    protected override void OnExit(ExitEventArgs e)
    {
        restoreWait?.Unregister(null);
        restoreEvent?.Dispose();
        if (ownsMutex) mutex?.ReleaseMutex();
        mutex?.Dispose();
        base.OnExit(e);
    }
}