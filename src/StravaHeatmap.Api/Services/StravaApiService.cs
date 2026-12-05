using System.Net.Http.Headers;
using StravaHeatmap.Api.Dtos;

namespace StravaHeatmap.Api.Services;

// Strava's data endpoints (not the token endpoints).
public class StravaApiService
{
    private readonly HttpClient _httpClient;

    public StravaApiService(HttpClient httpClient)
    {
        _httpClient = httpClient;
    }

    // Fetches the athlete's activities, one page at a time.
    // Strava returns at most 200 records per request.
    public async Task<List<StravaActivityDto>> GetActivitiesAsync(
        string accessToken, int page, int perPage, CancellationToken ct)
    {
        return await StravaHttpHelper.SendJsonAsync<List<StravaActivityDto>>(
            _httpClient,
            () =>
            {
                var request = new HttpRequestMessage(
                    HttpMethod.Get,
                    $"/api/v3/athlete/activities?page={page}&per_page={perPage}");

                // Send the token in the Authorization header: "Bearer <token>"
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
                return request;
            },
            "activities request",
            ct);
    }
}
