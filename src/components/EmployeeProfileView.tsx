import React, { useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Camera,
  FileText,
  Info,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import {
  Button,
  Card,
  ModalDialog,
  PageHeader,
  SectionHeader,
  StatusLabel,
  getInitials,
} from './ui';

export interface PersonalProfileData {
  employeeId: string;
  fullName: string;
  preferredName?: string | null;
  jobTitle: string;
  department: string;
  employmentStatus: string;
  employmentType: string;
  joiningDate: string;
  managerName: string;
  workLocation: string;
  legalEntity: string;
  workEmail: string;
  personalEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  avatarDataUrl?: string | null;
}

export interface PersonalProfileDocumentItem {
  id: string;
  title: string;
  category: string;
  updatedDate: string;
  verified: boolean;
}

export interface PersonalProfileEditPatch {
  preferredName?: string | null;
  personalEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
}

export const ALLOWED_PROFILE_PHOTO_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
export const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

export function validateProfilePhotoFile(file: { type: string; size: number }): string | null {
  if (!ALLOWED_PROFILE_PHOTO_TYPES.has(file.type)) {
    return 'Unsupported image format. Please select a JPEG, PNG, or WebP image.';
  }
  if (file.size <= 0 || file.size > MAX_PROFILE_PHOTO_BYTES) {
    return 'Profile photo must be 2 MB or smaller.';
  }
  return null;
}

interface EmployeeProfileViewProps {
  mode: 'demo' | 'live';
  profile: PersonalProfileData;
  documents?: PersonalProfileDocumentItem[];
  storageConfigured?: boolean;
  onSavePersonalInfo: (patch: PersonalProfileEditPatch) => Promise<void> | void;
  onSavePhotoDemo?: (dataUrl: string | null) => void;
  onSavePhotoLive?: (file: File | null, onProgress: (percent: number) => void) => Promise<void>;
  onOpenPayslips?: () => void;
  onOpenDocuments?: () => void;
}

function statusTone(status: string): 'ok' | 'warn' | 'accent' | 'muted' {
  if (status === 'ACTIVE') return 'ok';
  if (status === 'PROBATION' || status === 'ONBOARDING') return 'accent';
  if (status === 'ON_LEAVE' || status === 'ON_NOTICE') return 'warn';
  return 'muted';
}

export function EmployeeProfileView({
  mode,
  profile,
  documents = [],
  storageConfigured = false,
  onSavePersonalInfo,
  onSavePhotoDemo,
  onSavePhotoLive,
  onOpenPayslips,
  onOpenDocuments,
}: EmployeeProfileViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const [preferredName, setPreferredName] = useState(profile.preferredName ?? '');
  const [personalEmail, setPersonalEmail] = useState(profile.personalEmail ?? '');
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [address, setAddress] = useState(profile.address ?? '');
  const [emergencyContact, setEmergencyContact] = useState(profile.emergencyContact ?? '');

  // Photo upload preview & progress state (Demo local-only or Live Firebase Storage)
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(profile.avatarDataUrl ?? null);
  const [selectedPhotoFile, setSelectedPhotoFile] = useState<File | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoProgress, setPhotoProgress] = useState<number>(0);
  const [photoError, setPhotoError] = useState('');

  const openEditModal = () => {
    setPreferredName(profile.preferredName ?? '');
    setPersonalEmail(profile.personalEmail ?? '');
    setPhone(profile.phone ?? '');
    setAddress(profile.address ?? '');
    setEmergencyContact(profile.emergencyContact ?? '');
    setEditError('');
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setEditError('');
    try {
      await onSavePersonalInfo({
        preferredName: preferredName.trim() || null,
        ...(mode === 'demo' ? { personalEmail: personalEmail.trim() || null } : {}),
        phone: phone.trim() || null,
        address: address.trim() || null,
        emergencyContact: emergencyContact.trim() || null,
      });
      setEditOpen(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update personal information.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const err = validateProfilePhotoFile(file);
    if (err) {
      setPhotoError(err);
      setSelectedPhotoFile(null);
      return;
    }
    setPhotoError('');
    setSelectedPhotoFile(file);
    setPhotoRemoved(false);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoPreview(reader.result);
      }
    };
    reader.onerror = () => {
      setPhotoError('Failed to read the selected image file. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  const canManagePhoto =
    (mode === 'demo' && Boolean(onSavePhotoDemo)) ||
    (mode === 'live' && Boolean(onSavePhotoLive));

  const handleSavePhoto = async () => {
    if (photoSaving) return;
    if (mode === 'demo' && onSavePhotoDemo) {
      onSavePhotoDemo(photoPreview);
      setPhotoModalOpen(false);
      return;
    }
    if (mode === 'live' && onSavePhotoLive) {
      if (!storageConfigured) {
        setPhotoError(
          'Firebase Storage is not configured for this environment. Contact your administrator.'
        );
        return;
      }
      if (!selectedPhotoFile && !photoRemoved) {
        setPhotoModalOpen(false);
        return;
      }
      setPhotoSaving(true);
      setPhotoProgress(0);
      setPhotoError('');
      try {
        await onSavePhotoLive(photoRemoved ? null : selectedPhotoFile, setPhotoProgress);
        setPhotoModalOpen(false);
      } catch (err) {
        setPhotoError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to update your profile photograph. Please retry.'
        );
      } finally {
        setPhotoSaving(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          mode === 'demo'
            ? 'Demo Preview · My Information · Self-Service Profile'
            : 'Live Self-Service · My Information'
        }
        title="My Profile"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManagePhoto && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setPhotoPreview(profile.avatarDataUrl ?? null);
                  setSelectedPhotoFile(null);
                  setPhotoRemoved(false);
                  setPhotoProgress(0);
                  setPhotoError('');
                  setPhotoModalOpen(true);
                }}
              >
                <Camera className="w-4 h-4" />
                <span>Update Photo</span>
              </Button>
            )}
            <Button variant="primary" size="md" onClick={openEditModal}>
              <Pencil className="w-4 h-4" />
              <span>Edit Personal Info</span>
            </Button>
          </div>
        }
      />

      {/* Profile Identity Header Card */}
      <Card padding="md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            {profile.avatarDataUrl ? (
              <img
                src={profile.avatarDataUrl}
                alt={profile.fullName}
                className="w-20 h-20 rounded-full object-cover border border-[#e6e7ea] shrink-0"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-20 h-20 rounded-full bg-[#eef5fd] border border-[#cce2fc] text-[#1f78dc] text-[24px] font-semibold flex items-center justify-center shrink-0 select-none"
              >
                {getInitials(profile.fullName)}
              </div>
            )}

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[20px] font-semibold text-[#14161c] m-0 truncate">
                  {profile.fullName}
                </h2>
                {profile.preferredName && (
                  <span className="text-[12.5px] text-[#7b7f8a]">
                    ({profile.preferredName})
                  </span>
                )}
                <StatusLabel tone={statusTone(profile.employmentStatus)}>
                  {profile.employmentStatus}
                </StatusLabel>
              </div>
              <div className="text-[14px] text-[#14161c] font-medium">
                {profile.jobTitle} · <span className="text-[#7b7f8a] font-normal">{profile.department}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-[#7b7f8a]">
                <span className="font-mono bg-[#f7f8fa] border border-[#e6e7ea] px-2 py-0.5 text-[#14161c]">
                  {profile.employeeId}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#2b8bf2]" />
                  {profile.workLocation}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-[#2b8bf2]" />
                  {profile.workEmail}
                </span>
              </div>
            </div>
          </div>
        </div>

        {mode === 'live' && (
          <div className="mt-4 pt-4 border-t border-[#e6e7ea] flex items-start gap-2.5 text-[12.5px] text-[#7b7f8a]">
            <Info className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
            <span>
              Profile photo storage rules (<code>storage.rules</code>) are prepared for tenant- and
              employee-scoped uploads, but Firebase Storage is not enabled in the current Live
              environment. Live photo uploads remain disabled until Storage is provisioned.
            </span>
          </div>
        )}
      </Card>

      {/* Main Profile Grid: Personal Information + Employment Information */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Personal Information (Editable subset) */}
        <Card padding="md" className="space-y-4">
          <SectionHeader
            title="Personal Information"
            icon={<User className="w-4 h-4" />}
            actions={
              <Button variant="secondary" size="sm" onClick={openEditModal}>
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </Button>
            }
          />
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13.5px] m-0">
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Full Legal Name</dt>
              <dd className="text-[#14161c] font-medium m-0">{profile.fullName}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Preferred Name</dt>
              <dd className="text-[#14161c] m-0">{profile.preferredName || '—'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Work Email</dt>
              <dd className="text-[#14161c] m-0 break-all">{profile.workEmail}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Personal Email</dt>
              <dd className="text-[#14161c] m-0 break-all">{profile.personalEmail || '—'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5 inline-flex items-center gap-1">
                <Phone className="w-3 h-3" /> Phone Number
              </dt>
              <dd className="text-[#14161c] m-0 tabular-nums">{profile.phone || '—'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Emergency Contact</dt>
              <dd className="text-[#14161c] m-0">{profile.emergencyContact || '—'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Residential Address</dt>
              <dd className="text-[#14161c] m-0">{profile.address || '—'}</dd>
            </div>
          </dl>
        </Card>

        {/* Employment Information (Strictly HR-Controlled Read-Only) */}
        <Card padding="md" className="space-y-4">
          <SectionHeader
            title="Employment Information"
            icon={<Briefcase className="w-4 h-4" />}
            badge="HR Controlled"
          />
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13.5px] m-0">
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Employee ID</dt>
              <dd className="text-[#14161c] font-mono m-0">{profile.employeeId}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Job Title</dt>
              <dd className="text-[#14161c] font-medium m-0">{profile.jobTitle}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Department</dt>
              <dd className="text-[#14161c] m-0">{profile.department}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Employment Type</dt>
              <dd className="text-[#14161c] m-0">{profile.employmentType}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Joining Date</dt>
              <dd className="text-[#14161c] m-0 tabular-nums">{profile.joiningDate}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Reporting Manager</dt>
              <dd className="text-[#14161c] m-0">{profile.managerName}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5">Work Location</dt>
              <dd className="text-[#14161c] m-0">{profile.workLocation}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#7b7f8a] mb-0.5 inline-flex items-center gap-1">
                <Building2 className="w-3 h-3" /> Legal Entity
              </dt>
              <dd className="text-[#14161c] m-0">{profile.legalEntity}</dd>
            </div>
          </dl>
        </Card>
      </div>

      {/* Compensation Privacy + Personal Documents */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card padding="md" className="space-y-3">
          <SectionHeader
            title="Compensation & Payslips"
            icon={<Wallet className="w-4 h-4" />}
            actions={
              onOpenPayslips ? (
                <Button variant="secondary" size="sm" onClick={onOpenPayslips}>
                  Open My Payslips
                </Button>
              ) : undefined
            }
          />
          <div className="p-3.5 bg-[#fafbfc] border border-[#e6e7ea] flex items-start gap-2.5 text-[13px] text-[#4b5563]">
            <Lock className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
            <div>
              <div className="font-medium text-[#14161c]">
                Compensation details are protected
              </div>
              <p className="m-0 mt-0.5 text-[12.5px] text-[#7b7f8a] leading-relaxed">
                Annual CTC and salary structures are not displayed on the general profile view.
                View your released monthly payslips in <strong>My Payslips</strong>.
              </p>
            </div>
          </div>
        </Card>

        <Card padding="md" className="space-y-3">
          <SectionHeader
            title="My Documents"
            icon={<FileText className="w-4 h-4" />}
            badge={documents.length}
            actions={
              mode === 'demo' && onOpenDocuments ? (
                <Button variant="secondary" size="sm" onClick={onOpenDocuments}>
                  View All
                </Button>
              ) : undefined
            }
          />
          {documents.length === 0 ? (
            <div className="p-4 border border-[#e6e7ea] bg-[#fafbfc] text-[13px] text-[#7b7f8a]">
              {mode === 'live'
                ? 'Employee document vault is not yet enabled in Live mode. Personal and policy documents will appear here once tenant-scoped document storage is provisioned.'
                : 'No personal documents or policies assigned yet.'}
            </div>
          ) : (
            <div className="border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
              {documents.slice(0, 4).map((doc) => (
                <div key={doc.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#14161c] truncate">{doc.title}</div>
                    <div className="text-[11.5px] text-[#7b7f8a]">
                      {doc.category} · Updated {doc.updatedDate}
                    </div>
                  </div>
                  <StatusLabel tone={doc.verified ? 'ok' : 'warn'}>
                    {doc.verified ? 'VERIFIED' : 'PENDING'}
                  </StatusLabel>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Edit Permitted Personal Information Modal */}
      <ModalDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Personal Information"
        subtitle="HR-controlled employment, department, role, and compensation fields remain read-only."
      >
        <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="prof-pref-name" className="block text-[12px] font-medium mb-1">
                Preferred Name
              </label>
              <input
                id="prof-pref-name"
                type="text"
                value={preferredName}
                onChange={(e) => setPreferredName(e.target.value)}
                maxLength={80}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
              />
            </div>
            <div>
              <label htmlFor="prof-phone" className="block text-[12px] font-medium mb-1">
                Phone Number
              </label>
              <input
                id="prof-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={30}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
              />
            </div>
          </div>

          {mode === 'demo' && (
            <div>
              <label htmlFor="prof-personal-email" className="block text-[12px] font-medium mb-1">
                Personal Email (Demo Local Only)
              </label>
              <input
                id="prof-personal-email"
                type="email"
                value={personalEmail}
                onChange={(e) => setPersonalEmail(e.target.value)}
                maxLength={120}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
              />
            </div>
          )}

          <div>
            <label htmlFor="prof-emergency" className="block text-[12px] font-medium mb-1">
              Emergency Contact
            </label>
            <input
              id="prof-emergency"
              type="text"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
              maxLength={120}
              placeholder="Name · Relationship · Phone"
              className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
            />
          </div>

          <div>
            <label htmlFor="prof-address" className="block text-[12px] font-medium mb-1">
              Residential Address
            </label>
            <textarea
              id="prof-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              maxLength={240}
              className="w-full p-2.5 border border-[#e6e7ea] text-[13.5px]"
            />
          </div>

          <div className="p-2.5 bg-[#fafbfc] border border-[#e6e7ea] text-[12px] text-[#7b7f8a] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0" />
            <span>
              Employee ID ({profile.employeeId}), Department ({profile.department}), and Role cannot
              be edited via self-service.
            </span>
          </div>

          {editError && (
            <div role="alert" className="text-[12.5px] text-[#dc2626]">
              {editError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="md" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" loading={saving}>
              Save Personal Info
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Profile Photo Update Modal (Demo local-only or Live Firebase Storage) */}
      {canManagePhoto && (
        <ModalDialog
          open={photoModalOpen}
          onClose={() => {
            if (!photoSaving) setPhotoModalOpen(false);
          }}
          title={
            mode === 'demo'
              ? 'Update Profile Photograph (Demo Preview)'
              : 'Update Profile Photograph'
          }
          subtitle={
            mode === 'demo'
              ? 'Stored locally in Demo browser state only. JPEG, PNG, or WebP up to 2 MB.'
              : 'Uploaded privately to your employee Storage folder. JPEG, PNG, or WebP up to 2 MB.'
          }
        >
          <div className="space-y-4">
            {mode === 'live' && !storageConfigured && (
              <div className="p-3 bg-[#fff7ed] border border-[#fed7aa] text-[12.5px] text-[#9a3412] flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Firebase Storage is not configured in this environment. Profile photo uploads are
                  unavailable until Storage is enabled.
                </span>
              </div>
            )}

            <div className="flex items-center gap-4">
              {photoPreview ? (
                <img
                  src={photoPreview}
                  alt="Preview"
                  className="w-20 h-20 rounded-full object-cover border border-[#e6e7ea]"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-[#eef5fd] border border-[#cce2fc] text-[#1f78dc] text-[22px] font-semibold flex items-center justify-center">
                  {getInitials(profile.fullName)}
                </div>
              )}
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoFileChange}
                  disabled={photoSaving || (mode === 'live' && !storageConfigured)}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={photoSaving || (mode === 'live' && !storageConfigured)}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{photoPreview ? 'Replace Image' : 'Select Image'}</span>
                  </Button>
                  {photoPreview && (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={photoSaving}
                      onClick={() => {
                        setPhotoPreview(null);
                        setSelectedPhotoFile(null);
                        setPhotoRemoved(true);
                        setPhotoError('');
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {photoSaving && mode === 'live' && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[12px] text-[#7b7f8a]">
                  <span>Uploading to secure Storage...</span>
                  <span className="tabular-nums">{photoProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-[#f1f5f9] overflow-hidden">
                  <div
                    className="h-full bg-[#2b8bf2] transition-all duration-150"
                    style={{ width: `${photoProgress}%` }}
                  />
                </div>
              </div>
            )}

            {photoError && (
              <div role="alert" className="text-[12.5px] text-[#dc2626]">
                {photoError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="md"
                disabled={photoSaving}
                onClick={() => setPhotoModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                loading={photoSaving}
                disabled={
                  photoSaving ||
                  (mode === 'live' && !storageConfigured) ||
                  (mode === 'live' && !selectedPhotoFile && !photoRemoved)
                }
                onClick={() => void handleSavePhoto()}
              >
                {photoError && mode === 'live' ? 'Retry Upload' : 'Save Photo'}
              </Button>
            </div>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}
