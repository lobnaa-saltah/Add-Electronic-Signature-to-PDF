export const SAVE_SIGNATURE_DATA_ENDPOINT = "http://localhost:3000/api/signature/save";

export function blobToBase64DataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error("تعذر قراءة بيانات الملف."));
        reader.readAsDataURL(blob);
    });
}

async function postSignatureSave(payload, endpoint = SAVE_SIGNATURE_DATA_ENDPOINT) {
    const response = await fetch(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json"
        },
        body: JSON.stringify(payload)
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data?.success === false) {
        throw new Error(data?.message || `فشل الحفظ عبر الـ API (HTTP ${response.status})`);
    }

    return data;
}

export async function updateSignatureImage({
    key,
    signatureImageBase64,
    endpoint = SAVE_SIGNATURE_DATA_ENDPOINT
}) {
    if (!signatureImageBase64) {
        throw new Error("لا توجد صورة توقيع لحفظها.");
    }

    const payload = {
        key: key || "",
        action: "update_signature",
        signatureImageBase64
    };

    const apiResponse = await postSignatureSave(payload, endpoint);

    return {
        saved: true,
        action: "update_signature",
        key: payload.key,
        signatureImageBase64,
        message: apiResponse?.message || "تم تحديث التوقيع وحفظه في الـ API بنجاح",
        response: apiResponse
    };
}

export async function saveSignedDocument({
    key,
    signer,
    signedPdfBase64,
    endpoint = SAVE_SIGNATURE_DATA_ENDPOINT
}) {
    if (!signedPdfBase64) {
        throw new Error("لا توجد بيانات ملف PDF موقّع للحفظ.");
    }

    const payload = {
        key: key || "",
        action: "save_document",
        signer: {
            fullName: signer?.fullName || "",
            jobTitle: signer?.jobTitle || "",
            signatureImageBase64: signer?.signatureImageBase64 || null
        },
        signedPdfBase64
    };

    const apiResponse = await postSignatureSave(payload, endpoint);

    return {
        saved: true,
        action: "save_document",
        key: payload.key,
        message: apiResponse?.message || "تم إضافة التوقيع وحفظ الملف بنجاح!",
        response: apiResponse
    };
}
