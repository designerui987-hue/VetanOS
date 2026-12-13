import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { getFirebaseStorage, isFirebaseStorageConfigured } from '../lib/firebase';
import type { SessionMode } from '../rbac';

export const ALLOWED_STORAGE_PHOTO_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_STORAGE_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function buildEmployeeProfilePhotoPath(
  tenantId: string,
  employeeId: string,
  mimeType: string,
  timestampMs = Date.now()
): string {
  const cleanTenant = tenantId.trim();
  const cleanEmployee = employeeId.trim();
  if (!cleanTenant || !/^[a-zA-Z0-9_-]{1,64}$/.test(cleanTenant)) {
    throw new Error('Invalid tenantId for profile photo Storage path.');
  }
  if (!cleanEmployee || !/^[a-zA-Z0-9_-]{1,64}$/.test(cleanEmployee)) {
    throw new Error('Invalid employeeId for profile photo Storage path.');
  }
  const ext = EXTENSION_BY_MIME[mimeType];
  if (!ext) {
    throw new Error('Unsupported image format. Only JPEG, PNG, and WebP are permitted.');
  }
  return `tenants/${cleanTenant}/employees/${cleanEmployee}/profile/avatar-${timestampMs}.${ext}`;
}

export function isAuthorizedEmployeePhotoPath(
  storagePath: string,
  tenantId: string,
  employeeId: string
): boolean {
  const expectedPrefix = `tenants/${tenantId.trim()}/employees/${employeeId.trim()}/profile/`;
  if (!storagePath.startsWith(expectedPrefix)) return false;
  const fileName = storagePath.slice(expectedPrefix.length);
  return Boolean(fileName) && !fileName.includes('..') && /^[a-zA-Z0-9._-]{1,128}$/.test(fileName);
}

export function formatProfilePhotoStorageError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: unknown }).code);
    if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
      return 'You are not authorized to update this profile photograph. Confirm your account is verified and ACTIVE.';
    }
    if (code === 'storage/canceled') {
      return 'Photo upload was canceled.';
    }
    if (code === 'storage/retry-limit-exceeded') {
      return 'Network timeout while uploading photograph. Please check your connection and retry.';
    }
    if (code === 'storage/quota-exceeded') {
      return 'Storage quota exceeded. Please contact your administrator.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Unable to upload profile photograph. Please try again.';
}

export async function uploadEmployeeProfilePhoto(params: {
  sessionMode: SessionMode;
  tenantId: string;
  employeeId: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<{ storagePath: string; downloadUrl: string }> {
  const { sessionMode, tenantId, employeeId, file, onProgress } = params;

  if (sessionMode !== 'live') {
    throw new Error('Demo Preview mode cannot upload files to Live Firebase Storage.');
  }
  if (!isFirebaseStorageConfigured()) {
    throw new Error(
      'Firebase Storage is not configured for this environment. Contact your administrator to enable Storage.'
    );
  }
  if (!ALLOWED_STORAGE_PHOTO_MIME_TYPES.has(file.type)) {
    throw new Error('Unsupported file type. Please choose a JPEG, PNG, or WebP image.');
  }
  if (file.size <= 0 || file.size > MAX_STORAGE_PHOTO_BYTES) {
    throw new Error('Profile photograph must be 2 MB or smaller.');
  }

  const storagePath = buildEmployeeProfilePhotoPath(tenantId, employeeId, file.type);
  const storageRef = ref(getFirebaseStorage(), storagePath);

  await new Promise<void>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type,
      cacheControl: 'private, max-age=3600',
    });
    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => reject(error),
      () => resolve()
    );
  });

  const downloadUrl = await getDownloadURL(storageRef);
  return { storagePath, downloadUrl };
}

export async function resolveEmployeeProfilePhotoUrl(
  storagePath: string | null | undefined
): Promise<string | null> {
  if (!storagePath || !isFirebaseStorageConfigured()) return null;
  try {
    return await getDownloadURL(ref(getFirebaseStorage(), storagePath));
  } catch {
    return null;
  }
}

export async function deleteEmployeeProfilePhoto(params: {
  sessionMode: SessionMode;
  storagePath: string;
  tenantId: string;
  employeeId: string;
}): Promise<void> {
  const { sessionMode, storagePath, tenantId, employeeId } = params;
  if (sessionMode !== 'live') {
    throw new Error('Demo Preview mode cannot delete files from Live Firebase Storage.');
  }
  if (!isFirebaseStorageConfigured()) return;
  if (!isAuthorizedEmployeePhotoPath(storagePath, tenantId, employeeId)) {
    throw new Error('Unauthorized Storage path for profile photo deletion.');
  }
  await deleteObject(ref(getFirebaseStorage(), storagePath));
}
