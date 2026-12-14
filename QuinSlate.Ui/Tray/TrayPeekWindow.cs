using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using QuinSlate.Ui.Interop;
using QuinSlate.Ui.Services;
using Serilog;
using System;
using System.Runtime.InteropServices;
using Windows.Graphics;
using WinRT.Interop;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// A non-activating WinUI 3 popup window — a thin frame and no title bar — that renders a
/// two-column preview of every buffer when the user hovers the tray icon. Replacing the
/// previous Win32 GDI implementation so that color emoji in tab titles render
/// correctly via WinUI 3 TextBlock.
/// </summary>
public sealed class TrayPeekWindow : IDisposable
{
    private const int ShowDelayMs = 600;

    private Window peekWindow;
    private TrayPeekPanel panel;
    private AppWindow appWindow;
    private IntPtr peekHwnd;
    private NativeMethods.WndProcDelegate subclassDelegate;
    private IntPtr originalWndProc;

    private readonly TrayPeekPlacement placement = new TrayPeekPlacement();
    private TrayPeekFadeIn fadeIn;
    private TrayPeekHoverTracker hoverTracker;
    private TrayPeekSlatePicker slatePicker;

    private DispatcherTimer showDelayTimer;
    private int windowWidth;
    private int windowHeight;
    private bool isVisible;
    private TrayPeekWarmUp warmUp;
    private bool disposed;
    private float dpiScale = 1.0f;
    private IntPtr storedTrayHwnd;
    private uint storedTrayIconId;

    private BufferService storedBufferService;
    private SettingsService storedSettingsService;
    private ElementTheme requestedTheme = ElementTheme.Default;

    /// <summary>
    /// Creates the peek window container. The underlying WinUI 3 <see cref="Window"/> is
    /// created by <see cref="WarmUp"/> at startup, or lazily on the first call to
    /// <see cref="Show"/> if no warm-up ran (e.g. peek was enabled from the tray menu later).
    /// </summary>
    public TrayPeekWindow()
    {
    }

    /// <summary>
    /// Builds the preview rows from <paramref name="bufferService"/> and
    /// <paramref name="settingsService"/>, positions the window above (or below)
    /// the tray icon, and shows it without activating the calling application.
    /// A short hover delay is introduced to match standard OS tooltip behavior.
    /// </summary>
    /// <param name="bufferService">Supplies in-memory buffer content.</param>
    /// <param name="settingsService">Supplies tab emoji and title metadata.</param>
    /// <param name="trayHwnd">The HWND that owns the tray icon.</param>
    /// <param name="trayIconId">The numeric ID passed to <c>Shell_NotifyIcon</c>.</param>
    public void Show(BufferService bufferService, SettingsService settingsService, IntPtr trayHwnd, uint trayIconId)
    {
        if (bufferService == null || settingsService == null)
        {
            return;
        }

        storedBufferService = bufferService;
        storedSettingsService = settingsService;
        storedTrayHwnd = trayHwnd;
        storedTrayIconId = trayIconId;

        // dpiScale is resolved from the tray icon's monitor in ExecuteShow, once the icon
        // rect is known, so it reflects the taskbar monitor's scale on a mixed-DPI setup.
        if (isVisible)
        {
            return;
        }

        StartShowDelayTimer();
    }

    /// <summary>
    /// Raised on the UI thread once a started warm-up ends — either it completed and the peek
    /// window was hidden again, or a hover takeover / teardown superseded it. Lets the host lift
    /// any state it held only for the warm-up's duration (the main window suppresses its
    /// inactive-shadow repaint across the warm-up's foreground steal). Only fires for a warm-up
    /// that <see cref="WarmUp"/> actually started.
    /// </summary>
    public event EventHandler WarmUpCompleted;

    /// <summary>
    /// Raised on the UI thread when the user clicks a slate row in the visible peek, with the
    /// zero-based tab position of that row (the same position its <c>Ctrl+N</c> shortcut selects).
    /// </summary>
    public event EventHandler<int> SlateClicked;

    /// <summary>
    /// Tells the peek the pointer has left the tray icon. A pending (not yet shown) peek is
    /// cancelled; a visible one stays up while the pointer is over the peek itself, so a slate can
    /// be clicked, and hides once the pointer is off both.
    /// </summary>
    public void EndTrayHover()
    {
        StopShowDelayTimer();
        if (isVisible && hoverTracker != null)
        {
            hoverTracker.CheckNow();
        }
    }

    /// <summary>
    /// Creates the peek window and runs its XAML island through a first composition pass at
    /// startup, off the hover path, via <see cref="TrayPeekWarmUp"/>. The window is shown
    /// non-activated and fully transparent (it is permanently layered with alpha 0 at rest, so
    /// nothing is painted on screen) and hidden again once its first frames have rendered.
    /// Without this, the island's first-ever bring-up — window class registration, content
    /// load, compositor/swap-chain creation — all runs when the user first hovers the tray
    /// icon; on slow integrated GPUs that cold start both lags the first peek and is the
    /// window where the layered-fade crash was observed
    /// (see Docs/Investigations/04-TRAY-PEEK-HOVER-FAILFAST-CRASH.md). Safe to call
    /// once after the main window is up; a hover arriving mid-warm-up simply takes over the
    /// already-created window.
    /// </summary>
    /// <returns>
    /// <c>true</c> if a warm-up was started and <see cref="WarmUpCompleted"/> will follow;
    /// <c>false</c> if it could not start (already created, disposed, or window bring-up failed),
    /// in which case no completion is raised.
    /// </returns>
    public bool WarmUp()
    {
        if (disposed || peekWindow != null)
        {
            return false;
        }

        EnsureWindowCreated();
        if (peekHwnd == IntPtr.Zero || appWindow == null)
        {
            return false;
        }

        // Size the window to the peek's real dimensions before its content loads. The panel fills
        // the window and builds its dithered background from its own actual size on Loaded, once —
        // so warming up at the default window size (~1139x659 DIP) both rasterises a ~4.7-megapixel
        // dithered bitmap on the UI thread (three times the cost of the whole warm-up at the real
        // size) and leaves that oversized brush to be stretched down into the 340x186 peek, which
        // re-quantises the dither and brings the banding back.
        dpiScale = NativeMethods.GetDpiForWindow(peekHwnd) / 96.0f;
        (windowWidth, windowHeight) = TrayPeekPlacement.CalculatePhysicalWindowSize(dpiScale);
        appWindow.Resize(new SizeInt32(windowWidth, windowHeight));

        warmUp = new TrayPeekWarmUp(panel, peekHwnd);
        warmUp.Completed += OnWarmUpEnded;
        warmUp.Start();
        return true;
    }

    private void OnWarmUpEnded(object sender, EventArgs e)
    {
        warmUp.Completed -= OnWarmUpEnded;
        warmUp = null;
        WarmUpCompleted?.Invoke(this, EventArgs.Empty);
    }

    private void CancelWarmUp()
    {
        if (warmUp != null)
        {
            // A hover takeover or teardown supersedes the warm-up before it finished; Cancel
            // raises its Completed exactly once, so the host still gets its terminal callback.
            warmUp.Cancel();
        }
    }

    /// <summary>
    /// Sets the theme the peek renders in. Applied to the panel immediately when the window already
    /// exists (its dithered background and row colours rebuild on the resulting theme change), and
    /// stored so a not-yet-created window adopts it on first bring-up.
    /// </summary>
    /// <param name="theme">The theme override (Default follows the Windows app theme).</param>
    public void SetRequestedTheme(ElementTheme theme)
    {
        requestedTheme = theme;
        if (panel != null)
        {
            panel.RequestedTheme = theme;
        }
    }

    /// <summary>
    /// Hides the peek window and stops the hover-check timer.
    /// </summary>
    public void Hide()
    {
        StopShowDelayTimer();

        if (peekHwnd == IntPtr.Zero || isVisible == false)
        {
            return;
        }

        fadeIn.Stop();
        hoverTracker.Stop();
        slatePicker.Stop();
        NativeMethods.ShowWindow(peekHwnd, NativeMethods.SW_HIDE);
        isVisible = false;
        Log.ForContext<TrayPeekWindow>().Debug("Peek hidden.");
    }

    /// <inheritdoc />
    public void Dispose()
    {
        if (disposed)
        {
            return;
        }

        disposed = true;

        CancelWarmUp();
        StopShowDelayTimer();
        if (fadeIn != null)
        {
            fadeIn.Stop();
        }

        if (hoverTracker != null)
        {
            hoverTracker.Stop();
            hoverTracker.PointerLeft -= OnPointerLeftPeek;
        }

        if (slatePicker != null)
        {
            slatePicker.SlateClicked -= OnSlateClicked;
            slatePicker.Dispose();
            slatePicker = null;
        }

        storedBufferService = null;
        storedSettingsService = null;

        if (peekWindow != null)
        {
            if (originalWndProc != IntPtr.Zero && peekHwnd != IntPtr.Zero)
            {
                NativeMethods.SetWindowLongPtr(peekHwnd, NativeMethods.GWLP_WNDPROC, originalWndProc);
                originalWndProc = IntPtr.Zero;
            }

            subclassDelegate = null;
            if (panel != null)
            {
                panel.ActualThemeChanged -= OnPanelActualThemeChanged;
            }
            peekWindow.Close();
            peekWindow = null;
            panel = null;
            appWindow = null;
            peekHwnd = IntPtr.Zero;
        }
    }

    private void EnsureWindowCreated()
    {
        if (peekWindow != null)
        {
            return;
        }

        peekWindow = new Window();

        panel = new TrayPeekPanel();
        panel.RequestedTheme = requestedTheme;
        peekWindow.Content = panel;

        peekHwnd = WindowNative.GetWindowHandle(peekWindow);
        if (peekHwnd == IntPtr.Zero)
        {
            return;
        }

        fadeIn = new TrayPeekFadeIn(peekHwnd);
        hoverTracker = new TrayPeekHoverTracker(placement, peekHwnd);
        hoverTracker.PointerLeft += OnPointerLeftPeek;
        slatePicker = new TrayPeekSlatePicker(panel, peekHwnd);
        slatePicker.SlateClicked += OnSlateClicked;

        TrayPeekWindowChrome.ApplyNonActivatingStyles(peekHwnd, fadeIn);
        appWindow = TrayPeekWindowChrome.ConfigurePresenter(peekHwnd);
        NativeMethods.SetRoundedCornerPreference(peekHwnd);
        NativeMethods.SetImmersiveDarkMode(peekHwnd, panel.ActualTheme == ElementTheme.Dark);
        panel.ActualThemeChanged += OnPanelActualThemeChanged;
        SubclassWndProc();
    }

    private void OnPointerLeftPeek(object sender, EventArgs e)
    {
        Hide();
    }

    private void OnSlateClicked(object sender, int tabPosition)
    {
        Hide();
        SlateClicked?.Invoke(this, tabPosition);
    }

    private void OnPanelActualThemeChanged(FrameworkElement sender, object args)
    {
        if (peekHwnd != IntPtr.Zero && panel != null)
        {
            NativeMethods.SetImmersiveDarkMode(peekHwnd, panel.ActualTheme == ElementTheme.Dark);
        }
    }

    private void SubclassWndProc()
    {
        subclassDelegate = PeekWndProc;
        IntPtr newProcPtr = Marshal.GetFunctionPointerForDelegate(subclassDelegate);
        originalWndProc = NativeMethods.SetWindowLongPtr(peekHwnd, NativeMethods.GWLP_WNDPROC, newProcPtr);
    }

    private IntPtr PeekWndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (msg == NativeMethods.WM_MOUSEACTIVATE)
        {
            return new IntPtr(NativeMethods.MA_NOACTIVATE);
        }

        return NativeMethods.CallWindowProc(originalWndProc, hWnd, msg, wParam, lParam);
    }

    private void StartShowDelayTimer()
    {
        if (showDelayTimer != null)
        {
            return;
        }

        showDelayTimer = new DispatcherTimer();
        showDelayTimer.Interval = TimeSpan.FromMilliseconds(ShowDelayMs);
        showDelayTimer.Tick += OnShowDelayTimerTick;
        showDelayTimer.Start();
    }

    private void StopShowDelayTimer()
    {
        if (showDelayTimer == null)
        {
            return;
        }

        showDelayTimer.Stop();
        showDelayTimer.Tick -= OnShowDelayTimerTick;
        showDelayTimer = null;
    }

    private void OnShowDelayTimerTick(object sender, object e)
    {
        StopShowDelayTimer();
        ExecuteShow();
    }

    private void ExecuteShow()
    {
        if (storedBufferService == null || storedSettingsService == null || disposed)
        {
            return;
        }

        TrayPeekRow[] rows = TrayPeekRowBuilder.Build(storedBufferService, storedSettingsService);
        EnsureWindowCreated();

        // A hover during the startup warm-up takes over the window: the warm-up's pending
        // hide-on-rendered must not fire later and hide a peek the user is looking at. The
        // window may still be in its warm-up show (transparent), which the normal flow below
        // handles — it repositions, replays the fade from alpha 0, and re-shows.
        CancelWarmUp();

        if (peekHwnd == IntPtr.Zero || isVisible)
        {
            return;
        }

        if (placement.TryQueryIconRect(storedTrayHwnd, storedTrayIconId, out NativeMethods.RECT iconRect) == false)
        {
            // Without a reliable icon rect the window cannot be placed next to the icon; skip
            // this show rather than flash it at a garbage position. The next hover retries.
            Log.ForContext<TrayPeekWindow>().Debug("Peek show skipped: tray icon rect unavailable.");
            return;
        }

        // Scale to the DPI of the monitor the tray icon sits on, not the system (primary
        // monitor) DPI. On a mixed-DPI setup the taskbar can be on a monitor whose scale
        // differs from the primary's, and system DPI would mis-size and mis-place the peek.
        dpiScale = NativeMethods.GetDpiForRect(iconRect) / 96.0f;

        panel.SetRows(rows);

        (windowWidth, windowHeight) = TrayPeekPlacement.CalculatePhysicalWindowSize(dpiScale);
        (int targetX, int targetY) = TrayPeekPlacement.CalculatePosition(iconRect, windowWidth, windowHeight, dpiScale);

        appWindow.MoveAndResize(new RectInt32(targetX, targetY, windowWidth, windowHeight));

        fadeIn.SetTransparent();

        bool slideUp = targetY < iconRect.Top;
        panel.PlayShowAnimation(slideUp);

        NativeMethods.ShowWindow(peekHwnd, NativeMethods.SW_SHOWNOACTIVATE);
        AssertTopmost();
        isVisible = true;
        Log.ForContext<TrayPeekWindow>().Debug("Peek shown.");

        fadeIn.Start();
        hoverTracker.Start(storedTrayHwnd, storedTrayIconId, dpiScale);
        slatePicker.Start(new NativeMethods.RECT
        {
            Left = targetX,
            Top = targetY,
            Right = targetX + windowWidth,
            Bottom = targetY + windowHeight,
        });
    }

    /// <summary>
    /// Re-establishes the window's topmost z-order. Required on every show: "Show Desktop"
    /// (Win+D) and other shell actions that hide all windows clear <c>WS_EX_TOPMOST</c>, and
    /// the peek window is created once and reused, so the topmost flag applied at creation is
    /// not enough — without re-asserting it, a demoted peek reappears behind other windows and
    /// stays there until the app restarts.
    /// </summary>
    private void AssertTopmost()
    {
        IntPtr exStyle = NativeMethods.GetWindowLongPtr(peekHwnd, NativeMethods.GWL_EXSTYLE);
        bool isTopmost = (exStyle.ToInt64() & NativeMethods.WS_EX_TOPMOST) != 0;
        if (isTopmost == false)
        {
            Log.ForContext<TrayPeekWindow>().Debug("Peek had lost topmost z-order (e.g. after Show Desktop); re-asserting.");
        }

        NativeMethods.SetWindowPos(
            peekHwnd,
            NativeMethods.HWND_TOPMOST,
            0, 0, 0, 0,
            NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE);
    }
}
