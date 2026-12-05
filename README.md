# Add-Electronic-Signature-to-PDF

A standalone, **100% offline-ready ASP.NET Core 8.0 MVC** application dedicated strictly to **Electronic Signature stamping on PDF documents** with an Arabic RTL interface (`Cairo` local typography), interactive last-page signature placement, live Cairo timestamping, explicit signature image update/local export controls, and clean REST API integration.

> **نبذة سريعة بالعربية:**  
> تطبيق ويب مستقل ويعمل أوفلاين بالكامل لإضافة **التوقيع الإلكتروني المعتمد** على الصفحة الأخيرة من ملفات الـ PDF بواجهة عربية كاملة (RTL)، مع دعم رسم التوقيع أو رفع صورته، حفظ صورة التوقيع محلياً أو تحديثها على الـ API عند الطلب، التوثيق التلقائي بالتاريخ والوقت بتوقيت القاهرة (نظام 12 ساعة)، تثبيت التوقيع وإرسال المستند النهائي للـ API، وطباعة نظيفة بدون ترويسة المتصفح.

---

## ✨ Key Features

- **API-Driven Document & Signer Loading (`key`-Based):** Reads `?key=...` from the URL (defaulting to `"DOC-2026-870"`), fetches `{ key, pdfBase64, signer: { fullName, jobTitle, signatureImageBase64 } }` via `getSignatureDataApi.js`, converts `pdfBase64` offline into a `File`, and jumps directly to the last page.
- **High-Accuracy PDF Rendering:** Converts PDF pages server-side into high-resolution PNG previews (`Docnet.Core` + `SkiaSharp` + `PdfSharpCore`) with zoom and pagination controls, plus a clean waiting state while loading.
- **Electronic Signature Card & Controls:**
  - Draw a signature directly on an HTML5 canvas (mouse, stylus, or touch) or upload an image file.
  - **تحديث التوقيع:** Explicitly persists modified signature images via `action: "update_signature"` (and remembers updated signatures across browser refreshes for the same document).
  - **حفظ الصورة على الجهاز:** Downloads the current signature canvas image locally as PNG when requested.
  - Drag and drop the signature card freely on the last page, or use size presets (`175px`, `200px`, `230px`) and position presets (`bottom-left`, `bottom-center`, `bottom-right`).
- **Live Local Cairo Timestamping:** Automatically computes and refreshes `DD/MM/YYYY - hh:mm AM/PM` (`Africa/Cairo`) in `signatureTimeUtils.js` without sending or receiving timestamps in the API.
- **Final PDF Stamping & Save (`إضافة التوقيع على الملف`):** Captures the signature card locally (`html2canvas`), stamps it accurately onto the last PDF page on the server (`/api/document/stamp-signature`), and submits `action: "save_document"` (`{ key, action, signer: { fullName, jobTitle, signatureImageBase64 }, signedPdfBase64 }`) via `saveSignatureDataApi.js`.
- **Clean Print Layout (`@media print`):** Hides sidebars, toolbars, and browser print headers/footers (`@page { margin: 0; }`) while fitting pages cleanly without blank trailing pages.

---

## 🛠️ Tech Stack

- **Backend:** ASP.NET Core 8.0 MVC (`net8.0`)
  - `Docnet.Core` (`2.6.0`) — PDF page rasterization
  - `PdfSharpCore` (`1.3.67`) — PDF inspection and signature stamping
  - `SkiaSharp` (`2.88.8`) — BGRA-to-PNG image encoding
- **Frontend:** Razor Views + CSS3 (Arabic RTL, local `Cairo` font) + Modular Vanilla ES6+ JavaScript + local `html2canvas` (`1.4.1`)

---

## 📁 Project Structure

```text
Add Signature/
├── AddSignature.csproj              # .NET 8.0 project file and NuGet dependencies
├── Program.cs                       # ASP.NET Core startup & DI configuration
├── appsettings.json                 # Application configuration
├── Controllers/
│   ├── HomeController.cs            # Serves main editor view (NoStore cache-control)
│   └── DocumentController.cs        # API endpoints: render-pages & stamp-signature
├── Models/
│   └── ErrorViewModel.cs            # Standard MVC error view model
├── Services/
│   └── PdfProcessingService.cs      # PDF rendering & signature stamping service
├── Views/
│   ├── Home/Index.cshtml            # Arabic RTL UI, waiting card, PDF viewer & signature controls
│   └── Shared/_Layout.cshtml        # Base layout loading local Cairo font & site.css
└── wwwroot/
    ├── css/site.css                 # Application, signature card & @media print styles
    ├── fonts/cairo/                 # Local Cairo font files (cairo.css + cairo.ttf)
    ├── images/kfslogo.png           # Application logo
    ├── lib/html2canvas/             # Local offline html2canvas.min.js (1.4.1)
    └── js/
        ├── app.js                   # Main UI orchestrator
        ├── getSignatureDataApi.js   # GET /api/signature/data?key=... & offline Base64 helpers
        ├── saveSignatureDataApi.js  # POST /api/signature/save (update_signature & save_document)
        ├── pdfViewer.js             # Page rendering, pagination & zoom state
        ├── pdfExporter.js           # Captures signature overlay and requests server-side stamping
        ├── signatureManager.js      # Canvas drawing, upload, dragging, sizing, local export & live clock
        ├── signatureChangeDetector.js # Compares old vs. new signature values
        ├── signatureTimeUtils.js    # Formats 12-hour English timestamps in Africa/Cairo timezone
        └── documentStorage.js       # IndexedDB fallback storage helper
```

---

## 🔌 API Endpoints

### Internal ASP.NET Core Endpoints (`DocumentController`)

| Method | Route | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/document/render-pages` | Accepts a `multipart/form-data` PDF file and returns page dimensions and base64 PNG previews. |
| `POST` | `/api/document/stamp-signature` | Stamps the rendered PNG signature card onto the specified PDF page (`pageIndex = -1` for last page) and returns `application/pdf`. |

### External Backend Endpoints

| Endpoint | Method | Purpose | Payload / Response |
| :--- | :--- | :--- | :--- |
| `http://localhost:3000/api/signature/data?key=...` | `GET` | Fetch document & signer | Returns `{ key, pdfBase64, signer: { fullName, jobTitle, signatureImageBase64 } }`. |
| `http://localhost:3000/api/signature/save` | `POST` | Update signature image | `{ key, action: "update_signature", signatureImageBase64 }` |
| `http://localhost:3000/api/signature/save` | `POST` | Save signed PDF document | `{ key, action: "save_document", signer: { fullName, jobTitle, signatureImageBase64 }, signedPdfBase64 }` |

---

## 🚀 Getting Started

### Prerequisites
- [.NET 8.0 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- Backend / [Mockoon](https://mockoon.com/) service listening on `http://localhost:3000` for `/api/signature/data` and `/api/signature/save`.

### Run Locally

```bash
dotnet restore
dotnet build
dotnet run --urls "http://localhost:5244"
```

Open `http://localhost:5244` (or `http://localhost:5244/?key=DOC-2026-870`) in your browser.
