/**
 * GBS Enterprise Real-Life Production Photography & Role Media Registry (v3.0)
 *
 * Strictly Authentic, Verified Local Real-Life Photographs for ALL 12 Roles
 * including Headmaster, Teacher, Student, Parent, Accountant, Secretary,
 * HR, Non-Teaching Staff, School Clinic Doctor & Nurse, Alumni, and Developer.
 * - Zero cartoons or generic placeholder icons.
 * - Zero broken external CDN/Unsplash dependencies (100% local /assets/* files).
 * - Supports personal uploaded passport photos (for Profile & Official Digital ID Cards)
 *   plus gallery rotation across verified role photos.
 */

export const REAL_LIFE_AVATARS = {
  ADMIN: [
    "/assets/real/headmaster_desk.jpg",
    "/assets/headmaster-photo.jpg",
    "/assets/previous-headmaster.jpg"
  ],
  SUPER_ADMIN: [
    "/assets/real/headmaster_desk.jpg",
    "/assets/headmaster-photo.jpg"
  ],
  HEADMASTER: [
    "/assets/real/headmaster_desk.jpg",
    "/assets/headmaster-photo.jpg"
  ],
  PRINCIPAL: [
    "/assets/real/headmaster_desk.jpg",
    "/assets/headmaster-photo.jpg"
  ],
  TEACHER: [
    "/assets/real/teacher_scanner.jpg",
    "/assets/images/classroom.jpg",
    "/assets/images/login-teacher.jpg"
  ],
  LECTURER: [
    "/assets/real/teacher_scanner.jpg",
    "/assets/images/classroom.jpg"
  ],
  STUDENT: [
    "/assets/real/student_elearning.jpg",
    "/assets/images/library.jpg",
    "/assets/images/login-student.jpg"
  ],
  PARENT: [
    "/assets/real/parent_mobile.jpg",
    "/assets/images/login-parent.jpg"
  ],
  GUARDIAN: [
    "/assets/real/parent_mobile.jpg",
    "/assets/images/login-parent.jpg"
  ],
  ACCOUNTANT: [
    "/assets/real/accountant_finance.jpg",
    "/assets/finance-hero-bg.jpg",
    "/assets/login-accountant.jpg"
  ],
  BURSAR: [
    "/assets/real/accountant_finance.jpg",
    "/assets/finance-hero-bg.jpg"
  ],
  STAFF: [
    "/assets/real/staff_gate_turnstile.jpg",
    "/assets/previous-headmaster.jpg",
    "/assets/login-staff.jpg"
  ],
  HR: [
    "/assets/real/hr_director_office.jpg",
    "/assets/hr-bg.jpg",
    "/assets/previous-headmaster.jpg"
  ],
  SECRETARY: [
    "/assets/real/secretary_office_desk.jpg",
    "/assets/previous-headmaster.jpg"
  ],
  CLINIC_DOCTOR: [
    "/assets/real/school_clinic_medical.jpg"
  ],
  CLINIC_NURSE: [
    "/assets/real/school_clinic_medical.jpg"
  ],
  CLINIC: [
    "/assets/real/school_clinic_medical.jpg"
  ],
  ALUMNI: [
    "/assets/real/alumni_convocation.jpg",
    "/assets/images/graduation.jpg"
  ],
  DEVELOPER: [
    "/assets/real/developer_engineer.jpg",
    "/assets/login-developer.jpg",
    "/assets/developer-dashboard-hero.jpg"
  ]
};

export const REAL_USER_AVATARS = REAL_LIFE_AVATARS;

export const LOCAL_FALLBACK_AVATARS = {
  ADMIN: "/assets/real/headmaster_desk.jpg",
  SUPER_ADMIN: "/assets/real/headmaster_desk.jpg",
  HEADMASTER: "/assets/real/headmaster_desk.jpg",
  PRINCIPAL: "/assets/real/headmaster_desk.jpg",
  TEACHER: "/assets/real/teacher_scanner.jpg",
  LECTURER: "/assets/real/teacher_scanner.jpg",
  STUDENT: "/assets/real/student_elearning.jpg",
  PARENT: "/assets/real/parent_mobile.jpg",
  GUARDIAN: "/assets/real/parent_mobile.jpg",
  ACCOUNTANT: "/assets/real/accountant_finance.jpg",
  BURSAR: "/assets/real/accountant_finance.jpg",
  STAFF: "/assets/real/staff_gate_turnstile.jpg",
  HR: "/assets/real/hr_director_office.jpg",
  SECRETARY: "/assets/real/secretary_office_desk.jpg",
  CLINIC_DOCTOR: "/assets/real/school_clinic_medical.jpg",
  CLINIC_NURSE: "/assets/real/school_clinic_medical.jpg",
  CLINIC: "/assets/real/school_clinic_medical.jpg",
  ALUMNI: "/assets/real/alumni_convocation.jpg",
  DEVELOPER: "/assets/real/developer_engineer.jpg"
};

export const ROLE_BACKGROUND_IMAGES = {
  ADMIN: "/assets/real/headmaster_desk.jpg",
  SUPER_ADMIN: "/assets/real/headmaster_desk.jpg",
  HEADMASTER: "/assets/real/headmaster_desk.jpg",
  PRINCIPAL: "/assets/real/headmaster_desk.jpg",
  CHANCELLOR: "/assets/real/headmaster_desk.jpg",
  TEACHER: "/assets/real/teacher_scanner.jpg",
  LECTURER: "/assets/real/teacher_scanner.jpg",
  STUDENT: "/assets/real/student_elearning.jpg",
  PARENT: "/assets/real/parent_mobile.jpg",
  GUARDIAN: "/assets/real/parent_mobile.jpg",
  ACCOUNTANT: "/assets/real/accountant_finance.jpg",
  BURSAR: "/assets/real/accountant_finance.jpg",
  STAFF: "/assets/real/staff_gate_turnstile.jpg",
  HR: "/assets/real/hr_director_office.jpg",
  SECRETARY: "/assets/real/secretary_office_desk.jpg",
  CLINIC_DOCTOR: "/assets/real/school_clinic_medical.jpg",
  CLINIC_NURSE: "/assets/real/school_clinic_medical.jpg",
  CLINIC: "/assets/real/school_clinic_medical.jpg",
  ALUMNI: "/assets/real/alumni_convocation.jpg",
  DEVELOPER: "/assets/real/developer_engineer.jpg"
};

export const ROLE_HERO_BANNERS = {
  ADMIN: "/assets/real/headmaster_desk.jpg",
  SUPER_ADMIN: "/assets/real/headmaster_desk.jpg",
  HEADMASTER: "/assets/real/headmaster_desk.jpg",
  PRINCIPAL: "/assets/real/headmaster_desk.jpg",
  CHANCELLOR: "/assets/real/headmaster_desk.jpg",
  TEACHER: "/assets/real/teacher_scanner.jpg",
  LECTURER: "/assets/real/teacher_scanner.jpg",
  STUDENT: "/assets/real/student_elearning.jpg",
  PARENT: "/assets/real/parent_mobile.jpg",
  GUARDIAN: "/assets/real/parent_mobile.jpg",
  ACCOUNTANT: "/assets/real/accountant_finance.jpg",
  BURSAR: "/assets/real/accountant_finance.jpg",
  STAFF: "/assets/real/staff_gate_turnstile.jpg",
  HR: "/assets/real/hr_director_office.jpg",
  SECRETARY: "/assets/real/secretary_office_desk.jpg",
  CLINIC_DOCTOR: "/assets/real/school_clinic_medical.jpg",
  CLINIC_NURSE: "/assets/real/school_clinic_medical.jpg",
  CLINIC: "/assets/real/school_clinic_medical.jpg",
  ALUMNI: "/assets/real/alumni_convocation.jpg",
  DEVELOPER: "/assets/real/developer_engineer.jpg"
};

function normalizeRoleKey(role = "ADMIN") {
  const raw = String(role || "ADMIN").trim().toUpperCase();
  if (raw === "DOCTOR") return "CLINIC_DOCTOR";
  if (raw === "NURSE") return "CLINIC_NURSE";
  return raw || "ADMIN";
}

export function getLocalFallbackAvatar(role = "ADMIN") {
  const normRole = normalizeRoleKey(role);
  return LOCAL_FALLBACK_AVATARS[normRole] || LOCAL_FALLBACK_AVATARS.ADMIN;
}

function getCurrentStoredUser() {
  try {
    const raw = localStorage.getItem("gbs_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function buildUserPhotoStorageKey(user = null) {
  const u = user || getCurrentStoredUser();
  if (!u || typeof u !== "object") return null;
  const tid = String(u.tenantId || u.tenant?.id || "1").trim();
  const ident = String(u.email || u.id || u.username || "").trim().toLowerCase();
  if (!ident) return null;
  return `gbs_user_photo_${tid}_${ident}`;
}

/**
 * Get the current active real-life avatar for a given role.
 * Strictly scopes custom photos to the signed-in individual account (never leaking across users of the same role).
 */
export function getUserAvatar(role = "ADMIN", user = null) {
  const normRole = normalizeRoleKey(role);
  const gallery = REAL_LIFE_AVATARS[normRole] || REAL_LIFE_AVATARS.ADMIN;
  try {
    const userKey = buildUserPhotoStorageKey(user);
    if (userKey) {
      const userPhoto = localStorage.getItem(userKey);
      if (userPhoto && (userPhoto.startsWith("data:image/") || userPhoto.startsWith("/") || userPhoto.startsWith("http"))) {
        return userPhoto;
      }
    }
    const savedIndex = parseInt(localStorage.getItem(`gbs_avatar_idx_${normRole}`) || "0", 10);
    const validIndex = Number.isNaN(savedIndex) ? 0 : Math.abs(savedIndex) % gallery.length;
    return gallery[validIndex] || gallery[0];
  } catch {
    return gallery[0];
  }
}

/**
 * Resolve the best profile / ID card photo for a specific user object,
 * falling back cleanly to their verified local real-life role photograph.
 */
export function getUserProfilePhoto(user = null, roleOverride = null) {
  const resolvedUser = user || getCurrentStoredUser();
  const role = normalizeRoleKey(roleOverride || resolvedUser?.role || "ADMIN");
  const candidate =
    resolvedUser?.avatarUrl ||
    resolvedUser?.profilePhoto ||
    resolvedUser?.photoUrl ||
    resolvedUser?.avatar ||
    resolvedUser?.passportPhoto ||
    "";
  if (
    typeof candidate === "string" &&
    candidate.trim().length > 0 &&
    !candidate.includes("unsplash.com")
  ) {
    return candidate.trim();
  }
  return getUserAvatar(role, resolvedUser);
}

/**
 * Save or clear an individual user's uploaded real HD profile photograph and broadcast update.
 * Uses account-scoped storage (`tenantId + email/id`) so users sharing a role never overwrite each other.
 */
export function saveUserCustomPhoto(role = "ADMIN", photoDataUrl = "", user = null) {
  const normRole = normalizeRoleKey(role);
  const resolvedUser = user || getCurrentStoredUser();
  const userKey = buildUserPhotoStorageKey(resolvedUser);
  try {
    // Purge legacy role-shared key so it never leaks to another user
    localStorage.removeItem(`gbs_custom_avatar_${normRole}`);
    if (userKey) {
      if (!photoDataUrl) {
        localStorage.removeItem(userKey);
      } else {
        localStorage.setItem(userKey, photoDataUrl);
      }
    }
    const nextAvatar = photoDataUrl || getUserAvatar(normRole, resolvedUser);
    window.dispatchEvent(
      new CustomEvent("gbs_user_avatar_changed", { detail: { role: normRole, userKey, avatar: nextAvatar } })
    );
    window.dispatchEvent(
      new CustomEvent("gbs_avatar_rotated", { detail: { role: normRole, userKey, newAvatar: nextAvatar } })
    );
    return nextAvatar;
  } catch {
    return getLocalFallbackAvatar(normRole);
  }
}

/**
 * Rotate to the next verified real-life local photo in the role gallery on click.
 */
export function rotateUserAvatar(role = "ADMIN") {
  const normRole = normalizeRoleKey(role);
  const gallery = REAL_LIFE_AVATARS[normRole] || REAL_LIFE_AVATARS.ADMIN;
  try {
    localStorage.removeItem(`gbs_custom_avatar_${normRole}`);
    const currentIndex = parseInt(localStorage.getItem(`gbs_avatar_idx_${normRole}`) || "0", 10);
    const nextIndex = ((Number.isNaN(currentIndex) ? 0 : currentIndex) + 1) % gallery.length;
    localStorage.setItem(`gbs_avatar_idx_${normRole}`, String(nextIndex));
    const nextPhoto = gallery[nextIndex] || gallery[0];
    window.dispatchEvent(
      new CustomEvent("gbs_user_avatar_changed", { detail: { role: normRole, avatar: nextPhoto } })
    );
    window.dispatchEvent(
      new CustomEvent("gbs_avatar_rotated", { detail: { role: normRole, newAvatar: nextPhoto } })
    );
    return nextPhoto;
  } catch {
    return gallery[0];
  }
}

/**
 * Get authentic real-life background photo for role login / dashboard surfaces.
 */
export function getRoleBackgroundImage(role = "ADMIN") {
  const normRole = normalizeRoleKey(role);
  return ROLE_BACKGROUND_IMAGES[normRole] || ROLE_BACKGROUND_IMAGES.ADMIN;
}

/**
 * Get verified widescreen real-life Hero Welcome Banner photograph matching the role.
 */
export function getRoleHeroBanner(role = "ADMIN") {
  const normRole = normalizeRoleKey(role);
  return ROLE_HERO_BANNERS[normRole] || ROLE_HERO_BANNERS.ADMIN;
}
