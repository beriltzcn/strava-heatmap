using Microsoft.EntityFrameworkCore;
using StravaHeatmap.Api.Data;

namespace StravaHeatmap.Api.Services;

// Coalesces triggers so new sync runs wake up the background location worker.
public sealed class LocationEnrichmentSignal
{
    private readonly SemaphoreSlim _signal = new(1, 1);

    public void Trigger()
    {
        if (_signal.CurrentCount == 0)
        {
            _signal.Release();
        }
    }

    public Task WaitAsync(CancellationToken ct) => _signal.WaitAsync(ct);
}

// Backfills Activity.Location in the background while respecting Nominatim's 1 req/s limit.
public sealed class LocationEnrichmentService : BackgroundService
{
    private static readonly TimeSpan RequestSpacing = TimeSpan.FromMilliseconds(1100);
    private const int MaxConsecutiveFailures = 3;

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly LocationEnrichmentSignal _signal;
    private readonly ILogger<LocationEnrichmentService> _logger;

    public LocationEnrichmentService(
        IServiceScopeFactory scopeFactory,
        LocationEnrichmentSignal signal,
        ILogger<LocationEnrichmentService> logger)
    {
        _scopeFactory = scopeFactory;
        _signal = signal;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Let the web host finish binding before starting external lookups.
        await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            await _signal.WaitAsync(stoppingToken);

            try
            {
                await EnrichPendingAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Unexpected error while resolving activity locations.");
            }
        }
    }

    private async Task EnrichPendingAsync(CancellationToken ct)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var geocoder = scope.ServiceProvider.GetRequiredService<GeocodingService>();

        var pending = await db.Activities
            .Where(a => a.SummaryPolyline != null && a.SummaryPolyline != "" && a.Location == null)
            .ToListAsync(ct);

        if (pending.Count == 0)
        {
            return;
        }

        // Seed a ~1 km grid cache from activities that already have a resolved location.
        var cellCache = new Dictionary<(double Lat, double Lng), string>();
        var known = await db.Activities
            .AsNoTracking()
            .Where(a => a.SummaryPolyline != null && a.SummaryPolyline != "" && a.Location != null)
            .Select(a => new { a.SummaryPolyline, a.Location })
            .ToListAsync(ct);

        foreach (var item in known)
        {
            if (PolylineHelper.TryDecodeFirstPoint(item.SummaryPolyline, out var kLat, out var kLng))
            {
                cellCache.TryAdd(ToGridCell(kLat, kLng), item.Location!);
            }
        }

        // Resolve newest activities first so recent routes get locations immediately.
        var ordered = pending.OrderByDescending(a => a.StartDate).ToList();
        var consecutiveFailures = 0;

        foreach (var activity in ordered)
        {
            ct.ThrowIfCancellationRequested();

            if (!PolylineHelper.TryDecodeFirstPoint(activity.SummaryPolyline, out var lat, out var lng))
            {
                continue;
            }

            var cell = ToGridCell(lat, lng);
            if (cellCache.TryGetValue(cell, out var cachedLocation))
            {
                activity.Location = cachedLocation;
                await db.SaveChangesAsync(ct);
                continue;
            }

            var resolved = await geocoder.ReverseGeocodeAsync(lat, lng, ct);
            if (!string.IsNullOrWhiteSpace(resolved))
            {
                cellCache[cell] = resolved;
                activity.Location = resolved;
                await db.SaveChangesAsync(ct);
                consecutiveFailures = 0;
            }
            else
            {
                consecutiveFailures++;
                if (consecutiveFailures >= MaxConsecutiveFailures)
                {
                    _logger.LogWarning("Stopping location enrichment pass after {Count} consecutive failures.",
                        consecutiveFailures);
                    break;
                }
            }

            await Task.Delay(RequestSpacing, ct);
        }
    }

    private static (double Lat, double Lng) ToGridCell(double lat, double lng)
    {
        return (Math.Round(lat, 2), Math.Round(lng, 2));
    }
}
