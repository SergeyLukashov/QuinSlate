using QuinSlate.Ui.Interop;
using System;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// Turns pointer input over the tray peek into slate picks: highlights the row under the pointer
/// and raises <see cref="SlateClicked"/> when a left press and release both land on the same row.
/// </summary>
internal sealed class TrayPeekSlatePicker : IDisposable
{
    private readonly TrayPeekPanel panel;
    private readonly IntPtr peekHwnd;
    private readonly TrayPeekMouseHook mouseHook;

    private int pressedRow = TrayPeekPanel.NoRow;

    /// <summary>Raised with the zero-based tab position of the clicked row.</summary>
    public event EventHandler<int> SlateClicked;

    public TrayPeekSlatePicker(TrayPeekPanel panel, IntPtr peekHwnd)
    {
        this.panel = panel;
        this.peekHwnd = peekHwnd;

        mouseHook = new TrayPeekMouseHook(panel.DispatcherQueue);
        mouseHook.PointerMoved += OnPointerMoved;
        mouseHook.PointerPressed += OnPointerPressed;
        mouseHook.PointerReleased += OnPointerReleased;
    }

    /// <summary>Starts tracking the pointer over the peek, whose window occupies <paramref name="peekRect"/>.</summary>
    public void Start(NativeMethods.RECT peekRect)
    {
        pressedRow = TrayPeekPanel.NoRow;
        panel.SetHighlightedRow(TrayPeekPanel.NoRow, false);
        mouseHook.Start(peekRect);
    }

    /// <summary>Stops tracking and clears any highlight.</summary>
    public void Stop()
    {
        mouseHook.Stop();
        pressedRow = TrayPeekPanel.NoRow;
        panel.SetHighlightedRow(TrayPeekPanel.NoRow, false);
    }

    /// <inheritdoc />
    public void Dispose()
    {
        mouseHook.PointerMoved -= OnPointerMoved;
        mouseHook.PointerPressed -= OnPointerPressed;
        mouseHook.PointerReleased -= OnPointerReleased;
        mouseHook.Dispose();
    }

    private void OnPointerMoved(object sender, NativeMethods.POINT screenPoint)
    {
        int row = RowAt(screenPoint);
        bool pressed = pressedRow != TrayPeekPanel.NoRow && row == pressedRow;
        panel.SetHighlightedRow(row, pressed);
    }

    private void OnPointerPressed(object sender, NativeMethods.POINT screenPoint)
    {
        pressedRow = RowAt(screenPoint);
        panel.SetHighlightedRow(pressedRow, true);
    }

    private void OnPointerReleased(object sender, NativeMethods.POINT screenPoint)
    {
        int row = RowAt(screenPoint);
        int pressed = pressedRow;
        pressedRow = TrayPeekPanel.NoRow;
        panel.SetHighlightedRow(row, false);

        if (row != TrayPeekPanel.NoRow && row == pressed)
        {
            SlateClicked?.Invoke(this, row);
        }
    }

    private int RowAt(NativeMethods.POINT screenPoint)
    {
        var clientOrigin = new NativeMethods.POINT();
        if (NativeMethods.ClientToScreen(peekHwnd, ref clientOrigin) == false)
        {
            return TrayPeekPanel.NoRow;
        }

        return panel.RowAt(screenPoint.X - clientOrigin.X, screenPoint.Y - clientOrigin.Y);
    }
}
