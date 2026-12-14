using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using QuinSlate.Ui.Components;
using QuinSlate.Ui.Constants;
using Windows.Foundation;
using Windows.UI.Text;

namespace QuinSlate.Ui.Tray;

/// <summary>
/// A two-column panel that displays a compact preview of every buffer. Used
/// inside the WinUI 3 tray peek window so that color emoji render correctly.
/// </summary>
public sealed partial class TrayPeekPanel : UserControl
{
    // Row text colour comes from the XAML {ThemeResource} foreground so it tracks the panel's own
    // element theme (a manual light/dark override, not the Windows theme). An empty buffer's
    // "(empty)" line is dimmed with opacity rather than a second brush, so the single themed
    // foreground still applies and updates live on a theme change.
    private const double EmptyPreviewOpacity = 0.6;

    // Fluent list-item feel: a pressed row reads lighter than a hovered one.
    private const double HoverHighlightOpacity = 1.0;
    private const double PressedHighlightOpacity = 0.6;
    private const double NoHighlightOpacity = 0.0;

    /// <summary>Row index meaning "no row" (the point is outside the slate rows).</summary>
    internal const int NoRow = -1;

    private readonly TextBlock[] numbers;
    private readonly TextBlock[] emojis;
    private readonly TextBlock[] titles;
    private readonly TextBlock[] previews;
    private readonly Border[] highlights;

    /// <summary>
    /// Initialises the panel and caches the row TextBlock references.
    /// </summary>
    public TrayPeekPanel()
    {
        InitializeComponent();
        AppNameTextBlock.Text = AppConstants.AppName;

        // The dithered background is applied on load (so ActualTheme is resolved) and rebuilt
        // on theme change; until then the XAML gradient on RootBorder shows.
        Loaded += OnPanelLoaded;
        ActualThemeChanged += OnPanelActualThemeChanged;

        numbers = new TextBlock[] { Number0, Number1, Number2, Number3, Number4 };
        emojis = new TextBlock[] { Emoji0, Emoji1, Emoji2, Emoji3, Emoji4 };
        titles = new TextBlock[] { Title0, Title1, Title2, Title3, Title4 };
        previews = new TextBlock[] { Preview0, Preview1, Preview2, Preview3, Preview4 };
        highlights = new Border[] { Highlight0, Highlight1, Highlight2, Highlight3, Highlight4 };
    }

    /// <summary>
    /// Updates every row from the supplied <paramref name="rows"/> array.
    /// Rows beyond the panel's row count are silently ignored.
    /// </summary>
    internal void SetRows(TrayPeekRow[] rows)
    {
        if (rows == null)
        {
            return;
        }

        int count = rows.Length < titles.Length ? rows.Length : titles.Length;
        for (int i = 0; i < count; i++)
        {
            TrayPeekRow row = rows[i];
            if (row == null)
            {
                numbers[i].Text = string.Empty;
                emojis[i].Text = string.Empty;
                titles[i].Text = string.Empty;
                previews[i].Text = string.Empty;
                continue;
            }

            numbers[i].Text = row.Number.ToString();
            emojis[i].Text = row.Emoji;
            titles[i].Text = row.Title;
            titles[i].FontStyle = FontStyle.Normal;

            if (row.IsEmpty)
            {
                previews[i].Text = "(empty)";
                previews[i].Opacity = EmptyPreviewOpacity;
            }
            else
            {
                previews[i].Text = row.Preview;
                previews[i].Opacity = 1.0;
            }
        }
    }

    /// <summary>
    /// Highlights <paramref name="row"/> (hovered, or pressed when <paramref name="pressed"/>) and
    /// clears every other row. Pass <see cref="NoRow"/> to clear all highlights.
    /// </summary>
    internal void SetHighlightedRow(int row, bool pressed)
    {
        double activeOpacity = pressed ? PressedHighlightOpacity : HoverHighlightOpacity;
        for (int i = 0; i < highlights.Length; i++)
        {
            highlights[i].Opacity = i == row ? activeOpacity : NoHighlightOpacity;
        }
    }

    /// <summary>
    /// Returns the zero-based slate row under a point given in physical pixels relative to the
    /// panel's top-left corner, or <see cref="NoRow"/> when the point is outside the slate rows.
    /// </summary>
    internal int RowAt(int physicalX, int physicalY)
    {
        if (XamlRoot == null || XamlRoot.RasterizationScale <= 0)
        {
            return NoRow;
        }

        double scale = XamlRoot.RasterizationScale;
        Point rowsOrigin = RowsGrid.TransformToVisual(this).TransformPoint(new Point(0, 0));
        double x = (physicalX / scale) - rowsOrigin.X;
        double y = (physicalY / scale) - rowsOrigin.Y;
        if (x < 0 || x >= RowsGrid.ActualWidth || y < 0)
        {
            return NoRow;
        }

        double rowBottom = 0;
        for (int i = 0; i < RowsGrid.RowDefinitions.Count; i++)
        {
            rowBottom += RowsGrid.RowDefinitions[i].ActualHeight;
            if (y < rowBottom)
            {
                return i;
            }
        }

        return NoRow;
    }

    /// <summary>
    /// Starts the GPU-accelerated entrance animation (slide up or down)
    /// for the panel content.
    /// </summary>
    /// <param name="slideUp">Whether to slide up (from bottom) or down (from top).</param>
    internal void PlayShowAnimation(bool slideUp)
    {
        double fromOffset = slideUp ? 12.0 : -12.0;
        GridAnimation.From = fromOffset;
        ShowStoryboard.Begin();
    }


    private void OnPanelLoaded(object sender, RoutedEventArgs e)
    {
        ApplyDitheredBackground();
    }

    private void OnPanelActualThemeChanged(FrameworkElement sender, object args)
    {
        ApplyDitheredBackground();
    }

    /// <summary>
    /// Replaces the peek window's XAML gradient with the dithered gradient for the current theme
    /// so it matches the main panel and does not band. Rendered at the panel's native pixel size
    /// (a stretched dithered bitmap re-bands). When a brush cannot be built the XAML gradient on
    /// RootBorder remains.
    /// </summary>
    private void ApplyDitheredBackground()
    {
        ImageBrush brush = DitheredGradientBrushFactory.CreateForElement(RootBorder);
        if (brush != null)
        {
            RootBorder.Background = brush;
        }
    }
}
