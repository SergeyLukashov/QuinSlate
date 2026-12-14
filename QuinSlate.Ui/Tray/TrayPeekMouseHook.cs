using Microsoft.UI.Dispatching;
using QuinSlate.Ui.Interop;
using Serilog;
using System;
using System.Runtime.InteropServices;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// Watches system mouse input through a low-level mouse hook while the tray peek is visible, so
/// the peek can react to the pointer without ever accepting input itself. The peek window is
/// permanently disabled — a disabled window cannot take keyboard focus, which is what keeps a
/// hover from pulling typing focus out of the editor — so it receives no mouse messages of its
/// own. A left press that starts inside the peek, and its matching release, are swallowed so they
/// never reach the window underneath.
/// </summary>
internal sealed class TrayPeekMouseHook : IDisposable
{
    private readonly DispatcherQueue dispatcherQueue;
    private readonly NativeMethods.LowLevelMouseProc hookProc;

    private IntPtr hookHandle;
    private NativeMethods.RECT peekRect;
    private bool pressStartedInside;
    private NativeMethods.POINT pendingMovePoint;
    private bool moveDispatchPending;

    /// <summary>Raised on the UI thread with the latest pointer position (physical screen pixels).</summary>
    public event EventHandler<NativeMethods.POINT> PointerMoved;

    /// <summary>Raised on the UI thread when a left press lands inside the peek.</summary>
    public event EventHandler<NativeMethods.POINT> PointerPressed;

    /// <summary>Raised on the UI thread when the left button is released after a press inside the peek.</summary>
    public event EventHandler<NativeMethods.POINT> PointerReleased;

    public TrayPeekMouseHook(DispatcherQueue dispatcherQueue)
    {
        this.dispatcherQueue = dispatcherQueue;

        // Held in a field for the hook's lifetime: the native side keeps only a function pointer,
        // so a collected delegate would crash the next time the hook fires.
        hookProc = OnLowLevelMouse;
    }

    /// <summary>Installs the hook (if not already installed) and tracks <paramref name="rect"/> as the peek's bounds.</summary>
    public void Start(NativeMethods.RECT rect)
    {
        peekRect = rect;
        pressStartedInside = false;

        if (hookHandle != IntPtr.Zero || dispatcherQueue == null)
        {
            return;
        }

        hookHandle = NativeMethods.SetWindowsHookEx(NativeMethods.WH_MOUSE_LL, hookProc, NativeMethods.GetModuleHandle(null), 0);
        if (hookHandle == IntPtr.Zero)
        {
            Log.ForContext<TrayPeekMouseHook>().Warning("Peek mouse hook could not be installed (Win32 error {Error}); slate clicks disabled for this show.", Marshal.GetLastWin32Error());
        }
    }

    /// <summary>Removes the hook. Safe to call when it is not installed.</summary>
    public void Stop()
    {
        pressStartedInside = false;
        if (hookHandle == IntPtr.Zero)
        {
            return;
        }

        NativeMethods.UnhookWindowsHookEx(hookHandle);
        hookHandle = IntPtr.Zero;
    }

    /// <inheritdoc />
    public void Dispose()
    {
        Stop();
    }

    private IntPtr OnLowLevelMouse(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode == NativeMethods.HC_ACTION && hookHandle != IntPtr.Zero)
        {
            NativeMethods.MSLLHOOKSTRUCT data = Marshal.PtrToStructure<NativeMethods.MSLLHOOKSTRUCT>(lParam);
            if (HandleMouseEvent(wParam.ToInt32(), data.pt))
            {
                return NativeMethods.HookSwallowEvent;
            }
        }

        return NativeMethods.CallNextHookEx(hookHandle, nCode, wParam, lParam);
    }

    // Runs inside the hook callback, which Windows abandons if it overruns LowLevelHooksTimeout and
    // which can fire inside a nested message pump. It therefore does only rect arithmetic here and
    // hands every reaction to the dispatcher queue rather than touching XAML.
    private bool HandleMouseEvent(int message, NativeMethods.POINT point)
    {
        switch (message)
        {
            case NativeMethods.WM_MOUSEMOVE:
                QueueMove(point);
                return false;

            case NativeMethods.WM_LBUTTONDOWN:
                if (IsInsidePeek(point) == false)
                {
                    return false;
                }

                pressStartedInside = true;
                dispatcherQueue.TryEnqueue(() => PointerPressed?.Invoke(this, point));
                return true;

            case NativeMethods.WM_LBUTTONUP:
                if (pressStartedInside == false)
                {
                    return false;
                }

                pressStartedInside = false;
                dispatcherQueue.TryEnqueue(() => PointerReleased?.Invoke(this, point));
                return true;

            default:
                return false;
        }
    }

    private void QueueMove(NativeMethods.POINT point)
    {
        pendingMovePoint = point;
        if (moveDispatchPending)
        {
            return;
        }

        moveDispatchPending = true;
        dispatcherQueue.TryEnqueue(() =>
        {
            moveDispatchPending = false;
            if (hookHandle != IntPtr.Zero)
            {
                PointerMoved?.Invoke(this, pendingMovePoint);
            }
        });
    }

    private bool IsInsidePeek(NativeMethods.POINT point)
    {
        return point.X >= peekRect.Left && point.X < peekRect.Right
            && point.Y >= peekRect.Top && point.Y < peekRect.Bottom;
    }
}
