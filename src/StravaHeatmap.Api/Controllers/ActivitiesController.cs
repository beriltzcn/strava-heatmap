using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using StravaHeatmap.Api.Data;
using StravaHeatmap.Api.Dtos;

namespace StravaHeatmap.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ActivitiesController : ControllerBase
{
    private readonly AppDbContext _db;
    
    public ActivitiesController(AppDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<IActionResult> GetAll(
        [FromQuery] int limit = 100,
        [FromQuery] bool onlyWithRoute = false,
        [FromQuery] string? sportType = null,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? to = null,
        CancellationToken ct = default)
    {
        if (limit < 1 || limit > 1000) limit = 100;

        var baseQuery = _db.Activities.AsNoTracking();

        if (onlyWithRoute)
        {
            baseQuery = baseQuery.Where(a => a.SummaryPolyline != null && a.SummaryPolyline != "");
        }

        // Collect all available sport types before applying filters so the UI dropdown
        // keeps every option even while a specific sport type is selected.
        var sportTypes = await baseQuery
            .Where(a => a.SportType != null && a.SportType != "")
            .Select(a => a.SportType!)
            .Distinct()
            .OrderBy(s => s)
            .ToListAsync(ct);

        var query = baseQuery;

        if (!string.IsNullOrWhiteSpace(sportType))
        {
            query = query.Where(a => a.SportType == sportType);
        }

        // NOTE: SQLite cannot translate ORDER BY or comparisons on DateTimeOffset columns.
        // So we apply date filters, sort, and limit in memory instead of in the database.
        // For personal use (thousands of activities) the cost is negligible;
        // if the dataset grows a lot we can change the column type (UTC DateTime
        // or a long) and move this back into SQL.
        var rows = await query
            .Select(a => new
            {
                a.Id,
                a.Name,
                a.SportType,
                a.StartDate,
                a.DistanceMeters,
                a.MovingTimeSeconds,
                a.TotalElevationGain,
                a.SummaryPolyline,
                a.Location
            })
            .ToListAsync(ct);

        var filtered = rows.AsEnumerable();

        if (from.HasValue)
        {
            var fromStart = new DateTimeOffset(from.Value.Date, from.Value.Offset);
            filtered = filtered.Where(a => a.StartDate >= fromStart);
        }

        if (to.HasValue)
        {
            var toExclusive = new DateTimeOffset(to.Value.Date.AddDays(1), to.Value.Offset);
            filtered = filtered.Where(a => a.StartDate < toExclusive);
        }

        var activities = filtered
            .OrderByDescending(a => a.StartDate)
            .Take(limit)
            .Select(a => new ActivitySummaryDto
            {
                Id = a.Id,
                Name = a.Name,
                SportType = a.SportType,
                StartDate = a.StartDate,
                DistanceKm = Math.Round(a.DistanceMeters / 1000.0, 2),
                MovingTimeMinutes = (int)Math.Round(a.MovingTimeSeconds / 60.0),
                ElevationGainMeters = a.TotalElevationGain,
                HasRoute = !string.IsNullOrEmpty(a.SummaryPolyline),
                Polyline = a.SummaryPolyline,
                Location = a.Location
            })
            .ToList();

        return Ok(new
        {
            count = activities.Count,
            sportTypes,
            activities
        });

    }
}
