using AddSignature.Services;
using Microsoft.AspNetCore.Mvc;

namespace AddSignature.Controllers;

[ApiController]
[Route("api/[controller]")]
[Produces("application/json")]
public class DocumentController : ControllerBase
{
    private readonly IPdfProcessingService _pdfService;
    private readonly ILogger<DocumentController> _logger;
    private readonly IServerErrorLogger _fileErrorLogger;

    public DocumentController(
        IPdfProcessingService pdfService,
        ILogger<DocumentController> logger,
        IServerErrorLogger fileErrorLogger)
    {
        _pdfService = pdfService ?? throw new ArgumentNullException(nameof(pdfService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
        _fileErrorLogger = fileErrorLogger ?? throw new ArgumentNullException(nameof(fileErrorLogger));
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
            _fileErrorLogger.LogError(
                source: "DocumentController.RenderPages",
                message: "Empty or missing PDF file upload.",
                httpContext: HttpContext,
                details: $"FileName={file?.FileName ?? "(null)"}, Length={file?.Length ?? 0}");
            return BadRequest(new RenderResultDto
            {
                Success = false,
                Step = "render-pages",
                ErrorCode = "PDF_EMPTY_UPLOAD",
                ErrorMessage = "يرجى اختيار ملف PDF صالح."
            });
        }

        if (!file.FileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) && file.ContentType != "application/pdf")
        {
            _fileErrorLogger.LogError(
                source: "DocumentController.RenderPages",
                message: "Uploaded file is not a valid PDF extension/content-type.",
                httpContext: HttpContext,
                details: $"Endpoint=POST api/document/render-pages, FileName={file.FileName}, ContentType={file.ContentType}, Length={file.Length}");
            return BadRequest(new RenderResultDto
            {
                Success = false,
                Step = "render-pages",
                ErrorCode = "PDF_INVALID_CONTENT_TYPE",
                ErrorMessage = "الملف المرفوع ليس ملف PDF صالح."
            });
        }

        try
        {
            var requestInfo = new PdfRequestDiagnostics
            {
                ControllerAction = "DocumentController.RenderPages",
                Endpoint = "POST api/document/render-pages",
                FileName = file.FileName,
                ContentType = file.ContentType,
                Parameters = $"FileLength={file.Length}"
            };
            await using var stream = file.OpenReadStream();
            var result = await _pdfService.RenderPagesAsync(stream, requestInfo, cancellationToken);

            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (InvalidDataException ex)
        {
            return BadRequest(new
            {
                success = false,
                step = ex.Data["Step"] ?? "render-pages",
                errorCode = ex.Data["ErrorCode"] ?? "PDF_INVALID_STREAM",
                errorMessage = ex.Message
            });
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("RenderPages request was cancelled by the client.");
            return StatusCode(StatusCodes.Status499ClientClosedRequest, new { success = false, errorMessage = "تم إلغاء الطلب." });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error rendering PDF pages for file: {FileName}", file.FileName);
            _fileErrorLogger.LogError(
                source: "DocumentController.RenderPages",
                message: ex.Message,
                exception: ex,
                httpContext: HttpContext,
                details: $"FileName={file.FileName}, Length={file.Length}");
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
            _fileErrorLogger.LogError(
                source: "DocumentController.StampSignature",
                message: "Empty or missing PDF file for stamping.",
                httpContext: HttpContext,
                details: $"FileName={file?.FileName ?? "(null)"}, Length={file?.Length ?? 0}");
            return BadRequest(new
            {
                success = false,
                step = "stamp-signature",
                errorCode = "PDF_EMPTY_UPLOAD",
                errorMessage = "يرجى إرفاق ملف PDF الأصلي."
            });
        }

        if (string.IsNullOrWhiteSpace(signatureBase64))
        {
            return BadRequest(new
            {
                success = false,
                step = "stamp-signature",
                errorCode = "SIGNATURE_IMAGE_MISSING",
                errorMessage = "بيانات صورة التوقيع الإلكتروني مفقودة."
            });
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
        catch (FormatException ex)
        {
            _fileErrorLogger.LogError(
                source: "DocumentController.StampSignature",
                message: "Invalid signature image Base64 format.",
                exception: ex,
                httpContext: HttpContext,
                details: $"FileName={file.FileName}");
            return BadRequest(new { success = false, errorMessage = "صيغة صورة التوقيع الإلكتروني (Base64) غير صالحة." });
        }

        try
        {
            var requestInfo = new PdfRequestDiagnostics
            {
                ControllerAction = "DocumentController.StampSignature",
                Endpoint = "POST api/document/stamp-signature",
                FileName = file.FileName,
                ContentType = file.ContentType,
                Parameters = $"FileLength={file.Length}, PageIndex={pageIndex}, SigX={sigX}, SigY={sigY}, SigW={sigWidth}, SigH={sigHeight}, SigPngBytes={signatureBytes.Length}"
            };
            await using var pdfStream = file.OpenReadStream();
            byte[] signedPdf = await _pdfService.StampSignatureAsync(
                pdfStream,
                signatureBytes,
                pageIndex,
                sigX,
                sigY,
                sigWidth,
                sigHeight,
                requestInfo,
                cancellationToken);

            return File(signedPdf, "application/pdf");
        }
        catch (InvalidDataException ex)
        {
            return BadRequest(new
            {
                success = false,
                step = ex.Data["Step"] ?? "stamp-signature",
                errorCode = ex.Data["ErrorCode"] ?? "PDF_INVALID_STREAM",
                errorMessage = ex.Message
            });
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("StampSignature request was cancelled by the client.");
            return StatusCode(StatusCodes.Status499ClientClosedRequest, new { success = false, errorMessage = "تم إلغاء الطلب." });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error stamping signature onto PDF file: {FileName}", file.FileName);
            _fileErrorLogger.LogError(
                source: "DocumentController.StampSignature",
                message: ex.Message,
                exception: ex,
                httpContext: HttpContext,
                details: $"FileName={file.FileName}, PageIndex={pageIndex}");
            return StatusCode(StatusCodes.Status500InternalServerError, new
            {
                success = false,
                errorMessage = $"حدث خطأ أثناء تثبيت التوقيع الإلكتروني على الـ PDF: {ex.Message}"
            });
        }
    }
}
