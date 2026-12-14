'use strict';

const prisma = require('./prisma.client');

let ensuredOnce = false;
let ensurePromise = null;

/**
 * Ensures additive columns and relational storage table for the
 * Universal Dynamic Personalised Login Background Engine exist in live PostgreSQL
 * without dropping or mutating any existing institutional rows.
 */
async function ensureLoginBackgroundTables() {
  if (ensuredOnce) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      if (typeof prisma.isPostgresOnline === 'function') {
        const online = await prisma.isPostgresOnline();
        if (!online) {
          ensuredOnce = true;
          return true;
        }
      }

      const ddlStatements = [
        `ALTER TABLE IF EXISTS tenants ADD COLUMN IF NOT EXISTS "allowPersonalisedLoginBackgrounds" BOOLEAN NOT NULL DEFAULT true`,
        `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS "profileImageId" TEXT`,
        `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS "imageVersion" INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS "personalisedLoginBackgroundEnabled" BOOLEAN NOT NULL DEFAULT true`,
        `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS "profileImageUpdatedAt" TIMESTAMP(3)`,
        `CREATE TABLE IF NOT EXISTS user_profile_images (
          "id" TEXT PRIMARY KEY,
          "productId" TEXT NOT NULL DEFAULT 'GBS_SCHOOL',
          "tenantId" INTEGER NOT NULL,
          "ownerAccountKey" TEXT NOT NULL,
          "userId" INTEGER,
          "imageVersion" INTEGER NOT NULL DEFAULT 1,
          "mimeType" TEXT NOT NULL,
          "width" INTEGER NOT NULL DEFAULT 0,
          "height" INTEGER NOT NULL DEFAULT 0,
          "byteSize" INTEGER NOT NULL DEFAULT 0,
          "sha256" TEXT NOT NULL,
          "isApproved" BOOLEAN NOT NULL DEFAULT true,
          "hdImageData" BYTEA,
          "thumbnailData" BYTEA,
          "storageRef" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS user_profile_images_product_tenant_owner_key ON user_profile_images ("productId", "tenantId", "ownerAccountKey")`,
        `CREATE INDEX IF NOT EXISTS user_profile_images_product_tenant_user_idx ON user_profile_images ("productId", "tenantId", "userId")`,
        `CREATE INDEX IF NOT EXISTS user_profile_images_product_tenant_idx ON user_profile_images ("productId", "tenantId")`,
        `CREATE INDEX IF NOT EXISTS user_profile_images_sha256_idx ON user_profile_images ("sha256")`,
        `CREATE TABLE IF NOT EXISTS product_external_accounts (
          "id" TEXT PRIMARY KEY,
          "productId" TEXT NOT NULL,
          "tenantId" INTEGER NOT NULL,
          "tenantCode" TEXT NOT NULL,
          "accountId" TEXT NOT NULL,
          "ownerAccountKey" TEXT NOT NULL UNIQUE,
          "email" TEXT,
          "username" TEXT,
          "staffId" TEXT,
          "role" TEXT NOT NULL DEFAULT 'STAFF',
          "isActive" BOOLEAN NOT NULL DEFAULT true,
          "isLocked" BOOLEAN NOT NULL DEFAULT false,
          "personalisedLoginBackgroundEnabled" BOOLEAN NOT NULL DEFAULT true,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE INDEX IF NOT EXISTS product_external_accounts_prod_tenant_idx ON product_external_accounts ("productId", "tenantId")`,
        `CREATE INDEX IF NOT EXISTS product_external_accounts_prod_code_idx ON product_external_accounts ("productId", "tenantCode")`,
        `CREATE INDEX IF NOT EXISTS product_external_accounts_prod_email_idx ON product_external_accounts ("productId", "email")`,
        `CREATE INDEX IF NOT EXISTS product_external_accounts_prod_user_idx ON product_external_accounts ("productId", "username")`,
        `CREATE INDEX IF NOT EXISTS product_external_accounts_prod_staff_idx ON product_external_accounts ("productId", "staffId")`,
        // Functional case-insensitive B-tree indexes for O(log N) lookup at 10,000+ accounts
        `CREATE INDEX IF NOT EXISTS users_lower_email_idx ON users (LOWER("email"))`,
        `CREATE INDEX IF NOT EXISTS users_lower_username_idx ON users (LOWER("username")) WHERE "username" IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS user_reg_profiles_lower_emp_idx ON user_registration_profiles (LOWER("employeeId")) WHERE "employeeId" IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS user_reg_profiles_lower_stu_idx ON user_registration_profiles (LOWER("linkedStudentId")) WHERE "linkedStudentId" IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS pea_prod_lower_email_idx ON product_external_accounts ("productId", LOWER("email")) WHERE "email" IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS pea_prod_lower_user_idx ON product_external_accounts ("productId", LOWER("username")) WHERE "username" IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS pea_prod_lower_staff_idx ON product_external_accounts ("productId", LOWER("staffId")) WHERE "staffId" IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS pea_prod_lower_acc_idx ON product_external_accounts ("productId", LOWER("accountId"))`
      ];

      for (const sql of ddlStatements) {
        await prisma.$executeRawUnsafe(sql);
      }
      ensuredOnce = true;
      return true;
    } catch (err) {
      console.warn('⚠️ [LOGIN-BG-DDL] Additive schema sync notice:', err.message);
      return false;
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

module.exports = {
  ensureLoginBackgroundTables
};
