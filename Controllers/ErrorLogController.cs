using AddSignature.Services;
using Microsoft.AspNetCore.Mvc;

namespace AddSignature.Controllers;

[ApiController]
[Route("api/error-log")]
[Produces("application/json")]
public class ErrorLogController : ControllerBase
{
    private readonly IServerErrorLogger _errorLogger;

    public ErrorLogController(IServerErrorLogger errorLogger)
    {
        _errorLogger = errorLogger ?? throw new ArgumentNullException(nameof(errorLogger));
    }

    [HttpPost]
    public IActionResult Post([FromBody] ClientErrorLogDto? payload)
    {
        if (payload == null)
        {
            return Ok(new { logged = false });
        }

        var detailParts = new List<string>();
        if (!string.IsNullOrWhiteSpace(payload.PageUrl))
        {
            detailParts.Add($"PageUrl={payload.PageUrl.Trim()}");
        }
        if (!string.IsNullOrWhiteSpace(payload.Details))
        {
            detailParts.Add(payload.Details.Trim());
        }
        if (!string.IsNullOrWhiteSpace(payload.Stack))
        {
            detailParts.Add($"Stack:\n{payload.Stack.Trim()}");
        }

        _errorLogger.LogError(
            source: string.IsNullOrWhiteSpace(payload.Source) ? "Client" : payload.Source,
            message: string.IsNullOrWhiteSpace(payload.Message) ? "Unspecified client error" : payload.Message,
            httpContext: HttpContext,
            key: payload.Key,
            requestUrl: payload.RequestUrl,
            httpStatus: payload.HttpStatus,
            details: detailParts.Count > 0 ? string.Join("\n", detailParts) : null,
            severity: string.IsNullOrWhiteSpace(payload.Severity) ? "ERROR" : payload.Severity);

        return Ok(new { logged = true });
    }
}

public sealed class ClientErrorLogDto
{
    public string? Severity { get; set; }
    public string? Source { get; set; }
    public string? Message { get; set; }
    public string? RequestUrl { get; set; }
    public string? PageUrl { get; set; }
    public string? Key { get; set; }
    public int? HttpStatus { get; set; }
    public string? Details { get; set; }
    public string? Stack { get; set; }
}
