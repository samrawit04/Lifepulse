/**
 * Cloudinary Direct Upload Utility
 *
 * Files go straight from the browser to Cloudinary, but only with a signature from
 * our backend (POST /api/uploads/signature). That way only signed-in users can upload,
 * and the Cloudinary secret stays on the server.
 *
 * Server settings (on Render): Cloudinary__CloudName, Cloudinary__ApiKey, Cloudinary__ApiSecret
 */
import { apiClient } from "@/integrations/api/client";

type UploadSignature = { cloud_name: string; api_key: string; timestamp: string; signature: string; folder: string };

async function getSignature(folder: string): Promise<UploadSignature | null> {
  try {
    const res = await apiClient.rawFetch("/api/uploads/signature", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder }),
    });
    if (res.status === 503) return null; // uploads not set up on the server yet
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.message || "Couldn't start the upload.");
    }
    return (await res.json()) as UploadSignature;
  } catch (err) {
    if (err instanceof TypeError) return null; // offline / server asleep: keep the file locally
    throw err;
  }
}

export interface UploadResult {
  url: string;
  publicId?: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
}

/**
 * Compresses an image file using HTML5 canvas as a lightweight fallback.
 * Keeps image payloads well below 100KB if direct cloud upload is unavailable.
 */
export async function compressImageClient(file: File | Blob, maxWidth = 1000, quality = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => resolve(e.target?.result as string);
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads a file (image, audio, video, document) directly to Cloudinary.
 * If Cloudinary is not configured or offline, falls back to a compressed data URL.
 */
export async function uploadToCloudinary(
  file: File | Blob,
  folder = "lifepulse_notes"
): Promise<string> {
  const sig = await getSignature(folder);
  if (!sig) {
    console.warn("[Cloudinary] Uploads aren't available right now. Falling back to a compressed copy kept in the note.");
    if (file.type.startsWith("image/")) {
      return compressImageClient(file);
    }
    // For non-images without cloud storage, return standard dataURL
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsDataURL(file);
    });
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", sig.api_key);
  formData.append("timestamp", sig.timestamp);
  formData.append("signature", sig.signature);
  formData.append("folder", sig.folder);

  const resourceType = file.type.startsWith("video/") || file.type.startsWith("audio/") ? "video" : "auto";
  const endpoint = `https://api.cloudinary.com/v1_1/${sig.cloud_name}/${resourceType}/upload`;

  const res = await fetch(endpoint, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData?.error?.message || `Cloudinary upload failed: ${res.statusText}`);
  }

  const data = await res.json();
  return data.secure_url as string;
}
