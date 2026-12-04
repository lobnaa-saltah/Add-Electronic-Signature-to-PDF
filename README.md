# Add-Electronic-Signature-to-PDF

A standalone **ASP.NET Core 8.0 MVC** application dedicated exclusively to **Electronic Signature stamping on PDF documents** with an Arabic RTL interface (`Cairo` typography), interactive last-page signature placement, OTP verification before final save, and clean API integration.

> **نبذة سريعة بالعربية:**  
> تطبيق ويب مستقل مخصّص لإضافة **التوقيع الإلكتروني المعتمد** على الصفحة الأخيرة من ملفات الـ PDF بواجهة عربية كاملة (RTL)، مع دعم الرسم أو رفع صورة التوقيع، التوثيق التلقائي بالتاريخ والوقت بتوقيت القاهرة (نظام 12 ساعة)، التحقق برمز OTP قبل الحفظ النهائي، وحفظ المستند الموقّع مباشرة عبر الـ API بدون تنزيل ملفات غير مرغوب فيها على جهاز المستخدم.

---

## ✨ Key Features

- **API-Driven Document & Signer Loading:** Fetches the initial PDF URL, `documentId`, and signer metadata (`fullName`, `jobTitle`, `signatureImage`, `signedAt`) via `signatureApi.js`, with a server-side proxy (`/api/document/fetch-remote`) to handle external origins (including Google Drive and LinkyHost links) cleanly without CORS errors.
- **High-Accuracy PDF Rendering:** Converts uploaded/fetched PDF pages server-side into high-resolution PNG images (`Docnet.Core` + `SkiaSharp` + `PdfSharpCore`) and automatically navigates to the **last page** for signature placement.
- **Electronic Signature Card & Pad:**
  - Draw a signature directly on an HTML5 canvas (mouse, stylus, or touch) or upload a signature image.
  - Drag and drop the signature card freely anywhere on the last page, or snap it using size presets (`175px`, `200px`, `230px`) and position presets (`bottom-left`, `bottom-center`, `bottom-right`).
  - Toggle signature placement on/off without altering existing PDF pages.
- **Automatic Cairo Timestamping & Change Detection:**
  - Generates English `DD/MM/YYYY - hh:mm AM/PM` timestamps in the `Africa/Cairo` timezone (`signatureTimeUtils.js`).
  - Detects genuine signature edits (`signatureChangeDetector.js`: `NO_SIGNATURE`, `NO_CHANGE`, `UPDATED`), auto-saves signature updates via API with a live sync indicator, and preserves custom signature edits across browser refreshes (`localStorage`).
- **OTP Verification Gate & API Persistence:**
  - Validates 4–6 digit OTP codes inside a dedicated verification modal (`otpModal.js` + `verifySignatureOtpApi.js`) before allowing final save.
  - Captures the signature card (`html2canvas`), stamps it accurately onto the last PDF page on the server (`/api/document/stamp-signature`), and persists the signed PDF payload (`saveSignedPdfApi.js`) via `POST` JSON.
- **Clean Print Support (`@media print`):**
  - Hides sidebars, toolbars, modals, and browser headers/footers (`@page { margin: 0; }`) while fitting pages cleanly without blank trailing pages.

---

## 🛠️ Tech Stack

- **Backend:** ASP.NET Core 8.0 MVC (`net8.0`)
  - `Docnet.Core` (`2.6.0`) — PDFium-based PDF page rasterization
  - `PdfSharpCore` (`1.3.67`) — PDF inspection and stamping the signature onto target page coordinates
  - `SkiaSharp` (`2.88.8`) — BGRA-to-PNG image encoding
- **Frontend:** Razor Views + CSS3 (Arabic RTL, `Cairo` font) + Modular Vanilla ES6+ JavaScript + `html2canvas` (`1.4.1`)

---

## 📁 Project Structure

```text
Add Signature/
├── AddSignature.csproj              # .NET 8.0 project file and NuGet dependencies
├── Program.cs                       # ASP.NET Core app startup & DI configuration
├── appsettings.json                 # Application configuration
├── Controllers/
│   ├── HomeController.cs            # Serves main editor view (NoStore cache-control)
│   └── DocumentController.cs        # API endpoints: render-pages, stamp-signature, fetch-remote
├── Models/
│   ├── SignatureRequestModel.cs     # View model for signature metadata
│   └── ErrorViewModel.cs            # Standard MVC error view model
├── Services/
│   └── PdfProcessingService.cs      # PDF rendering & signature stamping logic
├── Views/
│   ├── Home/Index.cshtml            # Main Arabic RTL UI, PDF canvas, signature card & OTP modal
│   └── Shared/_Layout.cshtml        # Base layout and Cairo font loading
└── wwwroot/
    ├── css/site.css                 # Application, signature card, OTP modal & @media print styles
    └── js/
        ├── apiConfig.js             # Central registry for all internal & external API endpoints
        ├── app.js                   # Main UI orchestrator (viewer, signature, OTP & save flows)
        ├── otpModal.js              # OTP verification dialog controller
        ├── pdfViewer.js             # Page rendering, pagination & zoom state
        ├── pdfExporter.js           # Captures signature overlay and requests server-side stamping
        ├── signatureManager.js      # Canvas drawing, upload, dragging, sizing & refresh persistence
        ├── documentStorage.js       # IndexedDB session storage fallback for loaded PDF files
        ├── signatureApi.js          # Loads initial document & signer payload + remote URL helpers
        ├── saveSignatureImageApi.js # Auto-saves modified signature images with updated timestamp
        ├── verifySignatureOtpApi.js # Validates OTP format & verifies code via API
        ├── saveSignedPdfApi.js      # Sends stamped signed PDF document payload to backend API
        ├── signatureChangeDetector.js # Compares old vs. new signature values
        └── signatureTimeUtils.js    # Formats 12-hour English timestamps in Africa/Cairo timezone
```

---

## 🔌 API Endpoints

All endpoint URLs are centralized in [`wwwroot/js/apiConfig.js`](wwwroot/js/apiConfig.js) so backend engineers can swap environments in one place.

### Internal ASP.NET Core Endpoints (`DocumentController`)

| Method | Route | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/document/render-pages` | Accepts a `multipart/form-data` PDF file and returns page dimensions and base64 PNG page previews. |
| `POST` | `/api/document/stamp-signature` | Stamps the rendered PNG signature card onto the specified PDF page (`pageIndex = -1` for last page) and returns `application/pdf`. |
| `GET` | `/api/document/fetch-remote?url=...` | Proxies remote PDF/image URLs server-side to avoid browser CORS restrictions. |

### External Workflow Endpoints (`wwwroot/js/apiConfig.js`)

| Key | Method | Default Endpoint | Purpose |
| :--- | :--- | :--- | :--- |
| `SIGNATURE_DATA` | `GET` | `https://signature-demo.free.beeceptor.com/api/signature-data` | Loads initial `documentId`, `pdfUrl`, and `signer` object (`fullName`, `jobTitle`, `signatureImageUrl`/`signatureImage`, `signedAt`). |
| `SAVE_SIGNATURE_IMAGE` | `POST` | `https://signature-demo.free.beeceptor.com/api/signature/save` | Auto-saves updated signature image and timestamp (`documentId`, `fullName`, `jobTitle`, `signatureImage`, `signedAt`). |
| `VERIFY_OTP` | `POST` | `http://localhost:3000/api/signature/verify-otp` | Verifies 4–6 digit OTP (`{ documentId, otpCode }`) before final PDF save; expects `{ verified: boolean, message?: string }`. |
| `SAVE_SIGNED_PDF` | `POST` | `http://localhost:3000/api/signature/save-signed-pdf` | Persists final signed PDF (`{ documentId, signer, signedAt, signedPdf }`); expects `{ success?: boolean, message?: string }`. |

---

## 🚀 Getting Started

### Prerequisites
- [.NET 8.0 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- Optional for local mock APIs: [Mockoon](https://mockoon.com/) (or backend service) listening on `http://localhost:3000` for `/api/signature/verify-otp` and `/api/signature/save-signed-pdf`.

### Run Locally

```bash
dotnet restore
dotnet build
dotnet run --urls "http://localhost:5244"
```

Then open `http://localhost:5244` in your browser.
