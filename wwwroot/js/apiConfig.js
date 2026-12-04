/**
 * Central API endpoint configuration for the standalone Add Signature module.
 * Backend engineers can update external or internal service URLs here in one place.
 */
export const API_ENDPOINTS = Object.freeze({
  // Internal ASP.NET Core MVC endpoints (DocumentController)
  RENDER_PAGES: "/api/document/render-pages",
  STAMP_SIGNATURE: "/api/document/stamp-signature",
  FETCH_REMOTE: "/api/document/fetch-remote",

  // External signature workflow endpoints
  SIGNATURE_DATA: "https://signature-demo.free.beeceptor.com/api/signature-data",
  SAVE_SIGNATURE_IMAGE: "https://signature-demo.free.beeceptor.com/api/signature/save",
  VERIFY_OTP: "http://localhost:3000/api/signature/verify-otp",
  SAVE_SIGNED_PDF: "http://localhost:3000/api/signature/save-signed-pdf",
});
