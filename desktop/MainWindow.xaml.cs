using Microsoft.Web.WebView2.Core;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Windows;

namespace Kamchatka.Desktop;

public partial class MainWindow : Window
{
    private Process? _serverProcess;
    private StreamWriter? _logWriter;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(2) };
    private int _port;

    public MainWindow()
    {
        InitializeComponent();
        Browser.NavigationCompleted += (_, args) =>
        {
            if (args.IsSuccess)
                LoadingOverlay.Visibility = Visibility.Collapsed;
            else
                SetLoadingText("КАРТА НЕ ЗАГРУЗИЛАСЬ. ПРОВЕРЬТЕ ЛОГИ.");
        };
    }

    private async void Window_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            var appDirectory = AppContext.BaseDirectory;
            var runtimeDirectory = Path.Combine(appDirectory, "runtime");
            var projectDirectory = Path.Combine(runtimeDirectory, "project");
            var nodeExecutable = Path.Combine(runtimeDirectory, "node.exe");
            var viteEntry = Path.Combine(projectDirectory, "node_modules", "vite", "bin", "vite.js");

            if (!File.Exists(nodeExecutable))
                throw new FileNotFoundException("The bundled Node.js runtime is missing.", nodeExecutable);
            if (!File.Exists(viteEntry))
                throw new FileNotFoundException("The bundled map runtime is missing.", viteEntry);

            var localData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Kamchatka");
            var dataDirectory = Path.Combine(localData, "data");
            var logDirectory = Path.Combine(localData, "logs");
            var webViewDirectory = Path.Combine(localData, "WebView2");
            Directory.CreateDirectory(dataDirectory);
            Directory.CreateDirectory(logDirectory);
            Directory.CreateDirectory(webViewDirectory);

            var logPath = Path.Combine(logDirectory, "desktop-server.log");
            _logWriter = new StreamWriter(new FileStream(
                logPath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
            {
                AutoFlush = true
            };

            _port = 43127;
            EnsurePortAvailable(_port);
            var startInfo = new ProcessStartInfo
            {
                FileName = nodeExecutable,
                WorkingDirectory = projectDirectory,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            startInfo.ArgumentList.Add(viteEntry);
            startInfo.ArgumentList.Add("preview");
            startInfo.ArgumentList.Add("--host");
            startInfo.ArgumentList.Add("127.0.0.1");
            startInfo.ArgumentList.Add("--port");
            startInfo.ArgumentList.Add(_port.ToString());
            startInfo.ArgumentList.Add("--strictPort");
            startInfo.Environment["KAMCHATKA_DATA_DIR"] = dataDirectory;

            _serverProcess = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
            _serverProcess.OutputDataReceived += (_, args) => WriteLog(args.Data);
            _serverProcess.ErrorDataReceived += (_, args) => WriteLog(args.Data);
            _serverProcess.Start();
            _serverProcess.BeginOutputReadLine();
            _serverProcess.BeginErrorReadLine();

            SetLoadingText("ЗАПУСК ЛОКАЛЬНОГО ДВИЖКА…");
            await WaitForServerAsync(_serverProcess, _port, TimeSpan.FromSeconds(75));

            await EnsureWebView2RuntimeAsync();

            SetLoadingText("ИНИЦИАЛИЗАЦИЯ 3D-ОКНА…");
            var environment = await CoreWebView2Environment.CreateAsync(
                browserExecutableFolder: null,
                userDataFolder: webViewDirectory);
            await Browser.EnsureCoreWebView2Async(environment);

            Browser.CoreWebView2.Settings.IsZoomControlEnabled = true;
            Browser.CoreWebView2.Settings.AreDevToolsEnabled = false;
            Browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
            Browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            Browser.CoreWebView2.Settings.IsBuiltInErrorPageEnabled = false;
            Browser.Source = new Uri($"http://127.0.0.1:{_port}/");
        }
        catch (Exception error)
        {
            SetLoadingText("ОШИБКА ЗАПУСКА");
            MessageBox.Show(
                $"Kamchatka Desktop could not start.\n\n{error.Message}\n\n" +
                "Check that Microsoft Edge WebView2 Runtime is installed. " +
                "The local server log is in %LOCALAPPDATA%\\Kamchatka\\logs.",
                "Kamchatka Desktop",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
            Close();
        }
    }

    private async Task EnsureWebView2RuntimeAsync()
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(
                CoreWebView2Environment.GetAvailableBrowserVersionString()))
                return;
        }
        catch
        {
        }

        var installer = Path.Combine(AppContext.BaseDirectory, "MicrosoftEdgeWebView2Setup.exe");
        if (!File.Exists(installer))
            throw new FileNotFoundException("The WebView2 Runtime installer is missing.", installer);

        SetLoadingText("УСТАНОВКА КОМПОНЕНТА ОТОБРАЖЕНИЯ…");
        var process = Process.Start(new ProcessStartInfo
        {
            FileName = installer,
            Arguments = "/silent /install",
            UseShellExecute = true
        });

        if (process is null)
            throw new InvalidOperationException("The WebView2 Runtime installer could not be started.");

        await process.WaitForExitAsync();
        if (process.ExitCode != 0)
            throw new InvalidOperationException(
                $"The WebView2 Runtime installer exited with code {process.ExitCode}.");
    }

    private async Task WaitForServerAsync(Process process, int port, TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        var healthUrl = $"http://127.0.0.1:{port}/api/health";

        while (DateTime.UtcNow < deadline)
        {
            if (process.HasExited)
                throw new InvalidOperationException(
                    $"The local map server stopped with exit code {process.ExitCode}.");

            try
            {
                using var response = await _http.GetAsync(healthUrl);
                if (response.IsSuccessStatusCode)
                    return;
            }
            catch (HttpRequestException)
            {
            }
            catch (TaskCanceledException)
            {
            }

            await Task.Delay(350);
        }

        throw new TimeoutException("The local map server did not become ready in time.");
    }

    private static void EnsurePortAvailable(int port)
    {
        try
        {
            using var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
        }
        catch (SocketException error)
        {
            throw new InvalidOperationException(
                $"The local application port {port} is already in use. Close another Kamchatka instance and try again.",
                error);
        }
    }

    private void SetLoadingText(string value)
    {
        if (!Dispatcher.CheckAccess())
        {
            Dispatcher.Invoke(() => SetLoadingText(value));
            return;
        }

        LoadingText.Text = value;
    }

    private void WriteLog(string? line)
    {
        if (string.IsNullOrWhiteSpace(line) || _logWriter is null)
            return;

        try
        {
            lock (_logWriter)
                _logWriter.WriteLine($"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {line}");
        }
        catch
        {
        }
    }

    private void Window_Closed(object? sender, EventArgs e)
    {
        try
        {
            if (_serverProcess is { HasExited: false })
                _serverProcess.Kill(entireProcessTree: true);
        }
        catch
        {
        }

        _serverProcess?.Dispose();
        _http.Dispose();
        _logWriter?.Dispose();
    }
}
