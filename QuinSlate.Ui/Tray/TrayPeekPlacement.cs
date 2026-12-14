using QuinSlate.Ui.Interop;
using Serilog;
using System;
using System.Runtime.InteropServices;
using Buffer = QuinSlate.Ui.Models.Buffer;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// Works out where the tray peek window goes and how big it is: queries the tray icon's on-screen
/// rect, sizes the window for a DPI scale, and places it above the icon (below it for a top
/// taskbar), clamped to the work area.
/// </summary>
internal sealed class TrayPeekPlacement
{
    private const int BufferCount = Buffer.MaxIndex - Buffer.MinIndex + 1;

    private const int LogicalWindowWidth = 340;
    private const int LogicalHeaderHeight = 26;
    private const int LogicalSeparatorHeight = 12;
    private const int LogicalLineHeight = 26;
    private const int LogicalPaddingY = 6;
    private const int LogicalFooterSeparatorHeight = 12;
    private const int LogicalFooterHeight = 26;

    // The nominal content height in DIPs. Since TrayPeekPanel's middle buffer-list region is
    // star-sized, this no longer has to match the client height pixel-for-pixel: any few-pixel
    // difference (DPI rounding, DWM frame inset) is absorbed by that star region rather than
    // clipping the footer. It still drives the window's on-screen size, so keep it a faithful
    // sum of the panel's fixed vertical bands.
    private const int LogicalWindowHeight = (BufferCount * LogicalLineHeight) + (LogicalPaddingY * 2) + LogicalHeaderHeight + LogicalSeparatorHeight + LogicalFooterSeparatorHeight + LogicalFooterHeight;
    private const int GapAboveTray = 8;

    private bool iconRectUnavailable;

    /// <summary>
    /// Queries the tray icon's screen rect. Returns <c>false</c> when the shell cannot supply it,
    /// in which case <paramref name="iconRect"/> must not be used.
    /// </summary>
    public bool TryQueryIconRect(IntPtr trayHwnd, uint trayIconId, out NativeMethods.RECT iconRect)
    {
        var identifier = new NativeMethods.NOTIFYICONIDENTIFIER();
        identifier.cbSize = (uint)Marshal.SizeOf(typeof(NativeMethods.NOTIFYICONIDENTIFIER));
        identifier.hWnd = trayHwnd;
        identifier.uID = trayIconId;
        identifier.guidItem = TrayIcon.TrayIconGuid;

        int hr = NativeMethods.Shell_NotifyIconGetRect(ref identifier, out iconRect);
        if (hr != NativeMethods.S_OK)
        {
            // The query failed, so iconRect is unreliable (the API may leave it unwritten).
            // Callers fail safe: skip the show, or treat the pointer as off-icon so the peek
            // hides rather than sticking on a stale rect.
            if (iconRectUnavailable == false)
            {
                iconRectUnavailable = true;
                Log.ForContext<TrayPeekWindow>().Warning("Shell_NotifyIconGetRect failed (HRESULT 0x{HResult:X8}); peek positioning and hover checks degraded until it recovers.", hr);
            }
            return false;
        }

        if (iconRectUnavailable)
        {
            iconRectUnavailable = false;
            Log.ForContext<TrayPeekWindow>().Information("Shell_NotifyIconGetRect recovered.");
        }

        return true;
    }

    /// <summary>Returns the peek window's outer size in physical pixels for <paramref name="dpiScale"/>.</summary>
    public static (int Width, int Height) CalculatePhysicalWindowSize(float dpiScale)
    {
        int width = (int)(LogicalWindowWidth * dpiScale);

        // Round the outer height UP. Truncating (as the width still does) can leave the client
        // area a pixel or two shorter than the content, which previously clipped the footer at
        // low DPI. With the panel's star-sized middle region absorbing any surplus, rounding up
        // only ever adds a sub-pixel of slack to that region and never clips header or footer.
        int height = (int)Math.Ceiling(LogicalWindowHeight * dpiScale);
        return (width, height);
    }

    /// <summary>
    /// Returns the window's top-left corner: centred above the icon, flipped below it when there is
    /// no room above (taskbar at top), and clamped horizontally to the work area.
    /// </summary>
    public static (int X, int Y) CalculatePosition(NativeMethods.RECT iconRect, int windowWidth, int windowHeight, float dpiScale)
    {
        int scaledGap = (int)(GapAboveTray * dpiScale);
        int iconCentreX = (iconRect.Left + iconRect.Right) / 2;
        int x = iconCentreX - (windowWidth / 2);
        int y = iconRect.Top - scaledGap - windowHeight;

        var workArea = new NativeMethods.RECT();
        NativeMethods.SystemParametersInfo(NativeMethods.SPI_GETWORKAREA, 0, ref workArea, 0);

        if (y < workArea.Top)
        {
            y = iconRect.Bottom + scaledGap;
        }

        if (x + windowWidth > workArea.Right)
        {
            x = workArea.Right - windowWidth;
        }

        if (x < workArea.Left)
        {
            x = workArea.Left;
        }

        return (x, y);
    }
}
