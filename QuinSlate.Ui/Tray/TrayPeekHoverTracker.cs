using Microsoft.UI.Xaml;
using QuinSlate.Ui.Interop;
using System;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// Polls the cursor while the peek is visible and raises <see cref="PointerLeft"/> once it is over
/// neither the tray icon (with a small slack margin, which also bridges the gap between icon and
/// peek) nor the peek window itself — so the pointer can travel from the icon onto the peek to
/// pick a slate without the peek disappearing under it.
/// </summary>
internal sealed class TrayPeekHoverTracker
{
    private const int HoverCheckIntervalMs = 150;
    private const int HoverHitExpansionLogical = 12;

    private readonly TrayPeekPlacement placement;
    private readonly IntPtr peekHwnd;

    private DispatcherTimer hoverTimer;
    private IntPtr trayHwnd;
    private uint trayIconId;
    private float dpiScale = 1.0f;

    /// <summary>Raised on the UI thread when the cursor is off both the icon and the peek.</summary>
    public event EventHandler PointerLeft;

    public TrayPeekHoverTracker(TrayPeekPlacement placement, IntPtr peekHwnd)
    {
        this.placement = placement;
        this.peekHwnd = peekHwnd;
    }

    /// <summary>Starts polling for the tray icon identified by <paramref name="hwnd"/> and <paramref name="iconId"/>.</summary>
    public void Start(IntPtr hwnd, uint iconId, float scale)
    {
        trayHwnd = hwnd;
        trayIconId = iconId;
        dpiScale = scale;

        if (hoverTimer != null)
        {
            return;
        }

        hoverTimer = new DispatcherTimer();
        hoverTimer.Interval = TimeSpan.FromMilliseconds(HoverCheckIntervalMs);
        hoverTimer.Tick += OnHoverTimerTick;
        hoverTimer.Start();
    }

    /// <summary>Stops polling.</summary>
    public void Stop()
    {
        if (hoverTimer == null)
        {
            return;
        }

        hoverTimer.Stop();
        hoverTimer.Tick -= OnHoverTimerTick;
        hoverTimer = null;
    }

    /// <summary>Checks the cursor immediately rather than waiting for the next poll.</summary>
    public void CheckNow()
    {
        if (IsCursorOverIconOrPeek() == false)
        {
            PointerLeft?.Invoke(this, EventArgs.Empty);
        }
    }

    private void OnHoverTimerTick(object sender, object e)
    {
        CheckNow();
    }

    private bool IsCursorOverIconOrPeek()
    {
        NativeMethods.POINT cursor;
        if (NativeMethods.GetCursorPos(out cursor) == false)
        {
            return true;
        }

        int scaledExpansion = (int)(HoverHitExpansionLogical * dpiScale);
        if (placement.TryQueryIconRect(trayHwnd, trayIconId, out NativeMethods.RECT iconRect))
        {
            bool overIcon = cursor.X >= iconRect.Left - scaledExpansion
                         && cursor.X <= iconRect.Right + scaledExpansion
                         && cursor.Y >= iconRect.Top - scaledExpansion
                         && cursor.Y <= iconRect.Bottom + scaledExpansion;
            if (overIcon)
            {
                return true;
            }
        }

        NativeMethods.RECT peekRect;
        if (peekHwnd != IntPtr.Zero && NativeMethods.GetWindowRect(peekHwnd, out peekRect))
        {
            return cursor.X >= peekRect.Left && cursor.X <= peekRect.Right
                && cursor.Y >= peekRect.Top && cursor.Y <= peekRect.Bottom;
        }

        return false;
    }
}
