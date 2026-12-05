using Microsoft.Extensions.Options;
using StravaHeatmap.Api.Options;

namespace StravaHeatmap.Api.Services;

// Talks to Strava's OAuth endpoints.
public class StravaAuthService
{
    private readonly HttpClient _httpClient;
    private readonly StravaOptions _options;

    public StravaAuthService(HttpClient httpClient, IOptions<StravaOptions> options)
    {
        _httpClient = httpClient;
        _options = options.Value;
    }

    // Ensures required Strava OAuth settings are configured before starting OAuth.
    public void EnsureConfigured()
    {
        if (string.IsNullOrWhiteSpace(_options.ClientId) ||
            string.IsNullOrWhiteSpace(_options.ClientSecret) ||
            string.IsNullOrWhiteSpace(_options.RedirectUri))
        {
            throw new StravaAuthException(
                "Strava credentials are not configured. Set Strava:ClientId, Strava:ClientSecret, and Strava:RedirectUri.",
                StatusCodes.Status500InternalServerError);
        }
    }

    // Builds the frontend URL to redirect back to after the OAuth callback finishes.
    public string BuildFrontendRedirectUrl(string queryString)
    {
        var baseUrl = string.IsNullOrWhiteSpace(_options.FrontendUrl)
            ? "/"
            : _options.FrontendUrl.TrimEnd('/') + "/";

        return $"{baseUrl}{queryString}";
    }

    // Builds the Strava URL the user is sent to.
    // state: a random value we generate for CSRF protection.
    public string BuildAuthorizationUrl(string state)
    {
        EnsureConfigured();

        return "https://www.strava.com/oauth/authorize"
             + $"?client_id={Uri.EscapeDataString(_options.ClientId)}"
             + $"&redirect_uri={Uri.EscapeDataString(_options.RedirectUri)}"
             + "&response_type=code"
             + "&approval_prompt=force"
             + "&scope=read,activity:read_all"
             + $"&state={Uri.EscapeDataString(state)}";
    }

    // Exchanges the one-time code from the browser for a long-lived token.
    public async Task<StravaTokenResponse> ExchangeCodeAsync(string code, CancellationToken ct)
    {
        EnsureConfigured();

        var form = new Dictionary<string, string>
        {
            ["client_id"] = _options.ClientId,
            ["client_secret"] = _options.ClientSecret,
            ["code"] = code,
            ["grant_type"] = "authorization_code"
        };

        return await PostTokenRequestAsync(form, ct);
    }

    // Gets a new access token once the current one has expired.
    public async Task<StravaTokenResponse> RefreshTokenAsync(string refreshToken, CancellationToken ct)
    {
        EnsureConfigured();

        var form = new Dictionary<string, string>
        {
            ["client_id"] = _options.ClientId,
            ["client_secret"] = _options.ClientSecret,
            ["refresh_token"] = refreshToken,
            ["grant_type"] = "refresh_token"
        };

        return await PostTokenRequestAsync(form, ct);
    }

    // Both requests go to the same endpoint, so the shared part lives here.
    private Task<StravaTokenResponse> PostTokenRequestAsync(
        Dictionary<string, string> form, CancellationToken ct)
    {
        return StravaHttpHelper.SendJsonAsync<StravaTokenResponse>(
            _httpClient,
            () => new HttpRequestMessage(HttpMethod.Post, "/oauth/token")
            {
                Content = new FormUrlEncodedContent(form)
            },
            "token request",
            ct);
    }
}
