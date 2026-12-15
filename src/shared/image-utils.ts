import { IMAGE_MAX_DIMENSION, IMAGE_JPEG_QUALITY, MAX_IMAGE_FILE_SIZE } from './constants';

/**
 * 图片压缩工具：Blob → 压缩后的 JPEG data URL。
 * 用 createImageBitmap + OffscreenCanvas 实现，
 * sidepanel（DOM 环境）与 background（Service Worker）均可使用。
 */

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return 'data:' + blob.type + ';base64,' + btoa(binary);
}

/**
 * 压缩图片为 JPEG data URL：
 * - 长边超过 IMAGE_MAX_DIMENSION 时等比缩小
 * - 统一转 JPEG（白底填充，避免 PNG 透明底转黑）
 * 无法解码（如部分无尺寸 SVG）或超体积时返回 null，调用方应跳过该图。
 */
export async function blobToCompressedDataUrl(blob: Blob): Promise<string | null> {
  try {
    if (!blob.type.startsWith('image/')) return null;
    if (blob.type === 'image/svg+xml') return null; // 视觉模型普遍不支持 SVG
    if (blob.size > MAX_IMAGE_FILE_SIZE) return null;

    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, IMAGE_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();

    const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: IMAGE_JPEG_QUALITY });
    return await blobToDataUrl(out);
  } catch {
    return null;
  }
}
