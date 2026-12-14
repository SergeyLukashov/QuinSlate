using Microsoft.UI.Xaml;
using QuinSlate.Ui.Interop;
using System;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// Fades the permanently layered peek window in from fully transparent by stepping its layered
/// alpha. The window's <c>WS_EX_LAYERED</c> style is never toggled — only the alpha changes (see
/// Docs/Investigations/04-TRAY-PEEK-HOVER-FAILFAST-CRASH.md).
/// </summary>
internal sealed class TrayPeekFadeIn
{
    private const int AnimationSteps = 6;
    private const int AnimationIntervalMs = 15;
    private const byte OpacityTransparent = 0;
    private const byte OpacityOpaque = 255;

    private readonly IntPtr hwnd;
    private DispatcherTimer animationTimer;
    private int animationStep;

    public TrayPeekFadeIn(IntPtr hwnd)
    {
        this.hwnd = hwnd;
    }

    /// <summary>Sets the window's alpha to fully transparent, its resting state.</summary>
    public void SetTransparent()
    {
        SetWindowOpacity(OpacityTransparent);
    }

    /// <summary>Starts the fade from the current (transparent) alpha up to opaque.</summary>
    public void Start()
    {
        Stop();

        animationStep = 0;
        animationTimer = new DispatcherTimer();
        animationTimer.Interval = TimeSpan.FromMilliseconds(AnimationIntervalMs);
        animationTimer.Tick += OnAnimationTimerTick;
        animationTimer.Start();
    }

    /// <summary>Stops a running fade, leaving the alpha where it is.</summary>
    public void Stop()
    {
        if (animationTimer == null)
        {
            return;
        }

        animationTimer.Stop();
        animationTimer.Tick -= OnAnimationTimerTick;
        animationTimer = null;
    }

    private void OnAnimationTimerTick(object sender, object e)
    {
        animationStep++;
        if (animationStep > AnimationSteps)
        {
            Stop();
            SetWindowOpacity(OpacityOpaque);
            return;
        }

        float t = (float)animationStep / AnimationSteps;
        float ease = 1.0f - (1.0f - t) * (1.0f - t);
        byte opacity = (byte)(OpacityOpaque * ease);
        SetWindowOpacity(opacity);
    }

    private void SetWindowOpacity(byte opacity)
    {
        NativeMethods.SetLayeredWindowAttributes(hwnd, 0, opacity, NativeMethods.LWA_ALPHA);
    }
}
