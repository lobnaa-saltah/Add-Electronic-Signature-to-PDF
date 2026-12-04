using AddSignature.Services;
using Microsoft.AspNetCore.Mvc;
using System.Net;
using System.Text.RegularExpressions;

namespace AddSignature.Controllers;

[ApiController]
[Route("api/[controller]")]
[Produces("application/json")]
public class DocumentController : ControllerBase
{
    private readonly IPdfProcessingService _pdfService;
    private readonly ILogger<DocumentController> _logger;
    private static readonly HttpClient _remoteHttpClient = new(new HttpClientHandler { AllowAutoRedirect = true })
    {
        Timeout = TimeSpan.FromSeconds(30)
    };

    public DocumentController(IPdfProcessingService pdfService, ILogger<DocumentController> logger)
    {
        _pdfService = pdfService ?? throw new ArgumentNullException(nameof(pdfService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    [HttpPost("render-pages")]
    [RequestSizeLimit(100 * 1024 * 1024)]
    [ProducesResponseType(typeof(RenderResultDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status500InternalServerError)]
    public async Task<IActionResult> RenderPages(
        [FromForm] IFormFile? file,
        CancellationToken cancellationToken = default)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest(new RenderResultDto
            {
                Success = false,
                ErrorMessage = "يرجى اختيار ملف PDF صالح."
            });
        }

        if (!file.FileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) && file.ContentType != "application/pdf")
        {
            return BadRequest(new RenderResultDto
            {
                Success = false,
                ErrorMessage = "الملف المرفوع ليس ملف PDF صالح."
            });
        }

        try
        {
            await using var stream = file.OpenReadStream();
            var result = await _pdfService.RenderPagesAsync(stream, cancellationToken);

            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("RenderPages request was cancelled by the client.");
            return StatusCode(StatusCodes.Status499ClientClosedRequest, new { success = false, errorMessage = "تم إلغاء الطلب." });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error rendering PDF pages for file: {FileName}", file.FileName);
            return StatusCode(StatusCodes.Status500InternalServerError, new RenderResultDto
            {
                Success = false,
                ErrorMessage = $"حدث خطأ غير متوقع أثناء معالجة المستند: {ex.Message}"
            });
        }
    }

    [HttpPost("stamp-signature")]
    [RequestSizeLimit(100 * 1024 * 1024)]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status500InternalServerError)]
    public async Task<IActionResult> StampSignature(
        [FromForm] IFormFile? file,
        [FromForm] string? signatureBase64,
        [FromForm] int pageIndex = -1,
        [FromForm] double sigX = 25,
        [FromForm] double sigY = 650,
        [FromForm] double sigWidth = 200,
        [FromForm] double sigHeight = 110,
        CancellationToken cancellationToken = default)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest(new { success = false, errorMessage = "يرجى إرفاق ملف PDF الأصلي." });
        }

        if (string.IsNullOrWhiteSpace(signatureBase64))
        {
            return BadRequest(new { success = false, errorMessage = "بيانات صورة التوقيع الإلكتروني مفقودة." });
        }

        byte[] signatureBytes;
        try
        {
            string cleanSig = signatureBase64;
            int sigComma = cleanSig.IndexOf(',');
            if (sigComma >= 0)
            {
                cleanSig = cleanSig.Substring(sigComma + 1);
            }
            signatureBytes = Convert.FromBase64String(cleanSig);
        }
        catch (FormatException)
        {
            return BadRequest(new { success = false, errorMessage = "صيغة صورة التوقيع الإلكتروني (Base64) غير صالحة." });
        }

        try
        {
            await using var pdfStream = file.OpenReadStream();
            byte[] signedPdf = await _pdfService.StampSignatureAsync(
                pdfStream,
                signatureBytes,
                pageIndex,
                sigX,
                sigY,
                sigWidth,
                sigHeight,
                cancellationToken);

            return File(signedPdf, "application/pdf");
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("StampSignature request was cancelled by the client.");
            return StatusCode(StatusCodes.Status499ClientClosedRequest, new { success = false, errorMessage = "تم إلغاء الطلب." });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error stamping signature onto PDF file: {FileName}", file.FileName);
            return StatusCode(StatusCodes.Status500InternalServerError, new
            {
                success = false,
                errorMessage = $"حدث خطأ أثناء تثبيت التوقيع الإلكتروني على الـ PDF: {ex.Message}"
            });
        }
    }

    [HttpGet("fetch-remote")]
    public async Task<IActionResult> FetchRemote([FromQuery] string? url, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(url))
        {
            return BadRequest(new { success = false, errorMessage = "الرابط مطلوب." });
        }

        string normalized = url.Trim();
        if (normalized.StartsWith("/http://", StringComparison.OrdinalIgnoreCase) ||
            normalized.StartsWith("/https://", StringComparison.OrdinalIgnoreCase))
        {
            normalized = normalized.Substring(1);
        }

        if (!Uri.TryCreate(normalized, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) ||
            uri.IsLoopback)
        {
            return BadRequest(new { success = false, errorMessage = "رابط غير صالح." });
        }

        // Convert Google Drive /file/d/{id}/view links to direct download URLs
        var driveMatch = Regex.Match(uri.AbsoluteUri, @"https?://drive\.google\.com/file/d/([^/]+)", RegexOptions.IgnoreCase);
        if (driveMatch.Success)
        {
            var fileId = driveMatch.Groups[1].Value;
            uri = new Uri($"https://drive.google.com/uc?export=download&id={fileId}");
        }

        try
        {
            using var response = await _remoteHttpClient.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                return StatusCode((int)response.StatusCode, new { success = false, errorMessage = $"فشل تحميل الملف البعيد (HTTP {(int)response.StatusCode})." });
            }

            var contentType = response.Content.Headers.ContentType?.MediaType ?? "application/octet-stream";

            // LinkyHost PDF viewer pages return HTML unless ?raw=true is requested
            if (contentType.Contains("text/html", StringComparison.OrdinalIgnoreCase))
            {
                string html = await response.Content.ReadAsStringAsync(cancellationToken);
                if (html.Contains("RAW_URL = \"/?raw=true\"", StringComparison.OrdinalIgnoreCase) ||
                    uri.Host.Contains("linkyhost", StringComparison.OrdinalIgnoreCase))
                {
                    var builder = new UriBuilder(uri);
                    var query = builder.Query.TrimStart('?');
                    builder.Query = string.IsNullOrEmpty(query) ? "raw=true" : $"{query}&raw=true";

                    using var rawResp = await _remoteHttpClient.GetAsync(builder.Uri, cancellationToken);
                    if (!rawResp.IsSuccessStatusCode)
                    {
                        return StatusCode((int)rawResp.StatusCode, new { success = false, errorMessage = "فشل جلب ملف PDF من الرابط." });
                    }
                    var rawBytes = await rawResp.Content.ReadAsByteArrayAsync(cancellationToken);
                    var rawType = rawResp.Content.Headers.ContentType?.MediaType ?? "application/pdf";
                    return File(rawBytes, rawType);
                }

                return BadRequest(new { success = false, errorMessage = "الرابط أعاد صفحة HTML بدلاً من ملف PDF أو صورة صالحة." });
            }

            var bytes = await response.Content.ReadAsByteArrayAsync(cancellationToken);
            return File(bytes, contentType);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error fetching remote asset from {Url}", uri);
            return StatusCode(StatusCodes.Status502BadGateway, new { success = false, errorMessage = $"تعذر جلب الملف من الرابط الخارجي: {ex.Message}" });
        }
    }
}
