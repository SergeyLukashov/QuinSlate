using Microsoft.UI.Windowing;
using QuinSlate.Ui.Interop;
using System;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// One-time Win32 and presenter setup that makes the peek window behave like a tooltip: never
/// activated, never focused, topmost, permanently layered, framed but without a title bar.
/// </summary>
internal static class TrayPeekWindowChrome
{
    /// <summary>
    /// Makes the window non-activating, topmost, permanently layered (resting at alpha 0) and
    /// disabled so it can never take keyboard focus.
    /// </summary>
    public static void ApplyNonActivatingStyles(IntPtr peekHwnd, TrayPeekFadeIn fadeIn)
    {
        IntPtr exStyle = NativeMethods.GetWindowLongPtr(peekHwnd, NativeMethods.GWL_EXSTYLE);
        long bits = exStyle.ToInt64();

        // WS_EX_LAYERED is set once here and never removed. It used to be added before each
        // show and stripped when the entrance fade finished, but flipping the style bit while
        // the XAML island is mid-composition intermittently fail-fasts the process inside
        // Microsoft.UI.Xaml.dll (stowed exception 0xc000027b / E_UNEXPECTED) on slower GPUs —
        // see Docs/Investigations/04-TRAY-PEEK-HOVER-FAILFAST-CRASH.md. A permanently layered
        // window renders identically; only the style *transition* raced the renderer.
        bits |= NativeMethods.WS_EX_NOACTIVATE | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_LAYERED;
        bits &= ~(long)NativeMethods.WS_EX_APPWINDOW;
        NativeMethods.SetWindowLongPtr(peekHwnd, NativeMethods.GWL_EXSTYLE, new IntPtr(bits));

        // A layered window is not displayed until SetLayeredWindowAttributes is called, so the
        // alpha must be initialised here; transparent is the correct resting state (every show
        // fades in from 0).
        fadeIn.SetTransparent();

        NativeMethods.SetWindowPos(
            peekHwnd,
            NativeMethods.HWND_TOPMOST,
            0, 0, 0, 0,
            NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE);

        // The peek is a tooltip: it must never take input. WS_EX_NOACTIVATE and MA_NOACTIVATE
        // stop *activation*, but the XAML island still grabs Win32 keyboard focus when the
        // window's content first loads — at startup (the warm-up) that blur reached the editor
        // and blanked its caret for a few frames mid-reveal (captured at 60 fps), and a later
        // first hover could steal a keystroke mid-typing the same way. A disabled window cannot
        // receive focus at all, so the grab fails and focus never leaves the editor; rendering
        // and composition are unaffected (the About modal relies on the same fact), hover
        // tracking is cursor-polling, and slate clicks come from a low-level mouse hook
        // (TrayPeekMouseHook) — none of it needs the window to accept input.
        NativeMethods.EnableWindow(peekHwnd, false);
    }

    /// <summary>
    /// Applies a fixed-size, always-on-top dialog presenter with a frame but no title bar and
    /// returns the window's <see cref="AppWindow"/>, or <c>null</c> if it cannot be resolved.
    /// </summary>
    public static AppWindow ConfigurePresenter(IntPtr peekHwnd)
    {
        var windowId = Microsoft.UI.Win32Interop.GetWindowIdFromWindow(peekHwnd);
        AppWindow appWindow = AppWindow.GetFromWindowId(windowId);
        if (appWindow == null)
        {
            return null;
        }

        var presenter = OverlappedPresenter.CreateForDialog();
        presenter.IsResizable = false;
        presenter.IsMaximizable = false;
        presenter.IsMinimizable = false;
        presenter.IsAlwaysOnTop = true;

        // Keep the real window frame (border yes, title bar no) exactly as MainWindow does. The
        // frame's 1px edge is what DWM draws — and it is themed dark in dark mode. A frameless
        // window (hasBorder: false) plus a forced rounded-corner mask leaves the bare window
        // backdrop exposed along the straight edges between the masked corners, which reads as
        // intermittent near-white strips on a dark surface; the frame covers that boundary.
        presenter.SetBorderAndTitleBar(true, false);
        appWindow.SetPresenter(presenter);
        return appWindow;
    }
}
