/**
 * Contracts for the Users & Access administration API (COW-163).
 *
 * The D1 `users` / `user_locations` tables are the managed directory; the
 * Cloudflare Access JWT stays the only proof of identity. These schemas are
 * the validation boundary for every directory mutation, and the DTO shapes
 * are what the admin app may ever see — identity material such as
 * `external_subject` and `auth_provider` is deliberately absent.
 */
import { z } from "zod";

export const USER_ROLES = ["viewer", "editor", "admin"] as const;
export type UserAdminRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["invited", "active", "suspended", "archived"] as const;
export type UserAdminStatus = (typeof USER_STATUSES)[number];

/** Location ids are slugs like `catskills` or `dive-motel`; never `all`/`*`. */
const locationIdPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export const locationIdSchema = z
  .string()
  .regex(locationIdPattern)
  .refine((value) => value !== "all" && value !== "*", "a location grant must name one location");

export const optionalReason = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .nullish()
  .transform((value) => value ?? null);

export const optionalDisplayName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .nullish()
  .transform((value) => (value === null || value === "" ? null : value));

/** Non-empty audit reason for every access change (COW-163 evidence rule). */
const requiredReason = z.string().trim().min(1).max(500);

/** POST /api/admin/users — invite a directory account. */
export const inviteUserSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3)
    .max(254)
    .transform((value) => value.toLowerCase())
    .refine((value) => /^[^\s@,;]+@[^\s@.,;][^\s@,;]*\.[^\s@.,;]{2,}$/.test(value), "invalid email"),
  displayName: optionalDisplayName,
  role: z.enum(USER_ROLES).default("viewer"),
  locationIds: z.array(locationIdSchema).max(64).default([]),
  reason: requiredReason,
});
export type InviteUserInput = z.infer<typeof inviteUserSchema>;

/** PATCH /api/admin/users/:id — role/status/global/display changes. At least one field. */
export const updateUserSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(USER_STATUSES).optional(),
    isGlobal: z.boolean().optional(),
    displayName: optionalDisplayName.optional(),
    reason: optionalReason,
  })
  .refine(
    (value) =>
      value.role !== undefined ||
      value.status !== undefined ||
      value.isGlobal !== undefined ||
      value.displayName !== undefined,
    "at least one field must change",
  );
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** PUT /api/admin/users/:id/locations — full replacement of user_locations. */
export const replaceUserLocationsSchema = z.object({
  locationIds: z.array(locationIdSchema).max(64),
  reason: requiredReason,
});
export type ReplaceUserLocationsInput = z.infer<typeof replaceUserLocationsSchema>;

/** One location as exposed on directory rows (id + human name only). */
export const directoryLocationSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
});

/** One directory row as returned to the admin app. No identity material. */
export const adminUserDtoSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES),
  isGlobal: z.boolean(),
  locations: z.array(directoryLocationSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastSignInAt: z.string().nullable(),
  /** The row the authenticated caller's own directory record maps to. */
  isSelf: z.boolean(),
  /** Server-computed: the caller may mutate this row under the COW-163 matrix. */
  manageable: z.boolean(),
  /** Machine reason when manageable is false (never secret material). */
  blockedReason: z
    .enum(["self", "target_portfolio", "target_admin", "outside_scope", "target_immutable", "multi_property"])
    .nullable(),
  /**
   * Bootstrap visibility (COW-163 review): the email also appears in the
   * server-side Access env allowlists. The directory row is authoritative for
   * effective permissions; this only warns admins which accounts would regain
   * bootstrap access if the row were deleted.
   */
  envListed: z.object({
    admin: z.boolean(),
    portfolio: z.boolean(),
    grants: z.array(z.string()),
  }),
});
export type AdminUserDto = z.infer<typeof adminUserDtoSchema>;

/** GET /api/admin/users response envelope. */
export const userDirectorySchema = z.object({
  tenantId: z.string(),
  scope: z.enum(["portfolio", "locations"]),
  caller: z.object({
    email: z.string(),
    /** Effective application authority after the COW-163 directory overlay. */
    canManageUsers: z.boolean(),
    canGrantAdmin: z.boolean(),
    directoryRole: z.enum(USER_ROLES).nullable(),
    authorizedLocations: z.array(z.string()).nullable(),
  }),
  items: z.array(adminUserDtoSchema),
  nextCursor: z.string().nullable(),
});
export type UserDirectory = z.infer<typeof userDirectorySchema>;

/** One access-management audit entry (target_type = 'user'). */
export const accessAuditEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  actor: z.string().nullable(),
  targetId: z.string().nullable(),
  createdAt: z.string(),
  metadata: z.record(z.string(), z.unknown()),
});
export type AccessAuditEntry = z.infer<typeof accessAuditEntrySchema>;

/** GET /api/admin/users/audit response envelope. */
export const accessAuditPageSchema = z.object({
  tenantId: z.string(),
  items: z.array(accessAuditEntrySchema),
  nextCursor: z.string().nullable(),
});
export type AccessAuditPage = z.infer<typeof accessAuditPageSchema>;

/** Audit action taxonomy owned by COW-163. Everything else stays out of this view. */
export const ACCESS_AUDIT_ACTIONS = [
  "user_invited",
  "user_role_changed",
  "user_status_changed",
  "user_global_changed",
  "user_locations_changed",
  "user_self_registered",
  "user_directory_activated",
] as const;
export type AccessAuditAction = (typeof ACCESS_AUDIT_ACTIONS)[number];

/** Stable machine error codes surfaced by the user-admin surface. */
export const USER_ADMIN_ERRORS = {
  unauthorized: 401,
  forbidden: 403,
  invalidBody: 400,
  userExists: 409,
  lastPortfolioAdmin: 409,
  globalLocationsLocked: 409,
  selfModification: 403,
  adminGrantRequiresPortfolio: 403,
  userAdminRequiresAdmin: 403,
  concurrentModification: 409,
  unknownLocation: 404,
  userNotFound: 404,
  directoryUnavailable: 503,
} as const;
