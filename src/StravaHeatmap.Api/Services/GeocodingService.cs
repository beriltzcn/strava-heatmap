using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace StravaHeatmap.Api.Services;

// Resolves GPS coordinates into a short city/country label via OpenStreetMap Nominatim.
public class GeocodingService
{
    private readonly HttpClient _httpClient;
    private readonly ILogger<GeocodingService> _logger;

    public GeocodingService(HttpClient httpClient, ILogger<GeocodingService> logger)
    {
        _httpClient = httpClient;
        _logger = logger;
    }

    public async Task<string?> ReverseGeocodeAsync(double lat, double lng, CancellationToken ct)
    {
        var latStr = lat.ToString("F5", CultureInfo.InvariantCulture);
        var lngStr = lng.ToString("F5", CultureInfo.InvariantCulture);
        var url = $"/reverse?format=jsonv2&lat={latStr}&lon={lngStr}&zoom=14&accept-language=en";

        try
        {
            using var response = await _httpClient.GetAsync(url, ct);
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("Nominatim returned HTTP {StatusCode} for ({Lat}, {Lng}).",
                    (int)response.StatusCode, latStr, lngStr);
                return null;
            }

            var payload = await response.Content.ReadFromJsonAsync<NominatimResponse>(ct);
            return FormatLocation(payload?.Address);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            if (ct.IsCancellationRequested) throw;
            _logger.LogWarning(ex, "Reverse geocoding failed for ({Lat}, {Lng}).", latStr, lngStr);
            return null;
        }
    }

    private static string? FormatLocation(NominatimAddress? address)
    {
        if (address is null) return null;

        var place = FirstNonEmpty(
            address.City,
            address.Town,
            address.Village,
            address.Municipality,
            address.CityDistrict,
            address.Suburb,
            address.County,
            address.State);

        var country = address.CountryCode?.Trim().ToUpperInvariant();

        if (!string.IsNullOrWhiteSpace(place) && !string.IsNullOrWhiteSpace(country))
        {
            return $"{place}, {country}";
        }

        return !string.IsNullOrWhiteSpace(place) ? place : address.Country;
    }

    private static string? FirstNonEmpty(params string?[] values)
    {
        return values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))?.Trim();
    }

    private sealed class NominatimResponse
    {
        [JsonPropertyName("address")]
        public NominatimAddress? Address { get; set; }
    }

    private sealed class NominatimAddress
    {
        [JsonPropertyName("city")]
        public string? City { get; set; }

        [JsonPropertyName("town")]
        public string? Town { get; set; }

        [JsonPropertyName("village")]
        public string? Village { get; set; }

        [JsonPropertyName("municipality")]
        public string? Municipality { get; set; }

        [JsonPropertyName("city_district")]
        public string? CityDistrict { get; set; }

        [JsonPropertyName("suburb")]
        public string? Suburb { get; set; }

        [JsonPropertyName("county")]
        public string? County { get; set; }

        [JsonPropertyName("state")]
        public string? State { get; set; }

        [JsonPropertyName("country")]
        public string? Country { get; set; }

        [JsonPropertyName("country_code")]
        public string? CountryCode { get; set; }
    }
}
