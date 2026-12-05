using System.Net;
using System.Net.Http.Json;

namespace StravaHeatmap.Api.Services;

// Shared HTTP error handling and JSON deserialization for Strava API calls.
internal static class StravaHttpHelper
{
    public static async Task<T> SendJsonAsync<T>(
        HttpClient httpClient,
        Func<HttpRequestMessage> requestFactory,
        string requestLabel,
        CancellationToken ct)
    {
        try
        {
            using var request = requestFactory();
            using var response = await httpClient.SendAsync(request, ct);

            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync(ct);

                if (response.StatusCode == HttpStatusCode.TooManyRequests)
                {
                    throw new StravaAuthException(
                        "Strava API rate limit reached. Please wait a bit and try again.",
                        StatusCodes.Status429TooManyRequests);
                }

                var statusCode = (int)response.StatusCode >= 500
                    ? StatusCodes.Status502BadGateway
                    : (int)response.StatusCode;

                throw new StravaAuthException(
                    $"Strava {requestLabel} failed ({(int)response.StatusCode}): {body}",
                    statusCode);
            }

            var payload = await response.Content.ReadFromJsonAsync<T>(ct);
            return payload ?? throw new StravaAuthException(
                "Strava returned an empty response.",
                StatusCodes.Status502BadGateway);
        }
        catch (HttpRequestException ex)
        {
            // Network failure: no internet, DNS failure, certificate problem...
            throw new StravaAuthException(
                $"Could not reach Strava: {ex.Message}",
                StatusCodes.Status502BadGateway);
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            // The request timed out (the app itself is not shutting down).
            throw new StravaAuthException(
                "The Strava request timed out.",
                StatusCodes.Status504GatewayTimeout);
        }
    }
}
