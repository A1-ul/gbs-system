const bcrypt = require('bcryptjs');
const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');

/**
 * Retrieve all tenants with their subscription and user counts
 */
const getAllTenants = async () => {
  return await prisma.tenant.findMany({
    where: { isDeleted: false },
    include: {
      subscriptions: {
        take: 1,
        orderBy: { createdAt: 'desc' },
        include: { licenses: true }
      },
      _count: {
        select: { users: true }
      }
    },
    orderBy: { createdAt: 'desc' }
  });
};

const ALLOWED_TENANT_STATUSES = ['ACTIVE', 'GRACE_PERIOD', 'EXPIRED', 'SUSPENDED', 'LOCKED'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parsePositiveInt(val) {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = parseInt(s, 10);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function safeOperatorUserId(operatorUser) {
  if (!operatorUser) return null;
  if (String(operatorUser.role || '').trim().toUpperCase() === 'DEVELOPER') return null;
  return parsePositiveInt(operatorUser.id);
}

/**
 * Retrieve specific tenant by ID with active subscriptions and licenses
 */
const getTenantById = async (id) => {
  const numericId = parsePositiveInt(id);
  if (!numericId) {
    throw new AppError('Valid numeric tenant ID is required.', 400);
  }
  const tenant = await prisma.tenant.findUnique({
    where: { id: numericId },
    include: {
      subscriptions: {
        include: { licenses: true },
        orderBy: { createdAt: 'desc' }
      },
      _count: {
        select: { users: true }
      }
    }
  });

  if (!tenant || tenant.isDeleted) {
    throw new AppError('Tenant not found.', 404);
  }
  return tenant;
};

/**
 * Automated Enterprise Tenant Provisioning Engine
 * Creates:
 * 1. Unique Tenant with System Identifiers (TEN-2026-XXXXXX, GBS-ACC-XXXX)
 * 2. 4-Month Term Free Trial Subscription (120 Days, SUB-2026-XXXXXX)
 * 3. Default Enterprise License
 * 4. Tenant Administrator Account
 * 5. Permanent Audit Log Entry
 */
const createTenant = async (data = {}, operatorUser) => {
  const cleanName = String(data?.name || '').trim();
  if (cleanName.length < 2) {
    throw new AppError('Tenant institution name is required (at least 2 characters).', 400);
  }
  if (data.adminEmail && !EMAIL_RE.test(String(data.adminEmail).trim())) {
    throw new AppError('Please provide a valid administrator email address.', 400);
  }
  const maxUsers = data.maxUsers !== undefined ? Number(data.maxUsers) : 100;
  const maxStudents = data.maxStudents !== undefined ? Number(data.maxStudents) : 1000;
  if (!Number.isFinite(maxUsers) || maxUsers < 1 || !Number.isFinite(maxStudents) || maxStudents < 1) {
    throw new AppError('maxUsers and maxStudents must be positive numbers.', 400);
  }

  const year = new Date().getFullYear();
  const count = await prisma.tenant.count();
  const sequenceNum = count + 1;

  // Identification System
  const tenantCode = data.code && String(data.code).trim()
    ? (String(data.code).trim().toUpperCase().startsWith('GBS-') ? String(data.code).trim().toUpperCase() : `GBS-${String(data.code).trim().toUpperCase()}`)
    : `GBS-ACC-${String(sequenceNum).padStart(4, '0')}`;
  const cleanDomain = (data.domain && String(data.domain).trim())
    ? String(data.domain).trim().toLowerCase()
    : `${tenantCode.toLowerCase().replace(/[^a-z0-9]/g, '')}.gbs.edu`;

  const existingDup = await prisma.tenant.findFirst({
    where: {
      OR: [
        { code: { equals: tenantCode, mode: 'insensitive' } },
        { domain: { equals: cleanDomain, mode: 'insensitive' } }
      ]
    },
    select: { id: true, code: true, domain: true }
  });
  if (existingDup) {
    throw new AppError(`A tenant with code "${tenantCode}" or domain "${cleanDomain}" already exists.`, 409);
  }

  const startDate = new Date();
  const endDate = new Date(startDate.getTime() + 120 * 24 * 60 * 60 * 1000); // 4-month term free trial (120 days)
  const opUid = safeOperatorUserId(operatorUser);

  // Execute ACID Transaction for Provisioning
  const provisionedTenant = await prisma.$transaction(async (tx) => {
    // 1. Create Tenant
    const tenant = await tx.tenant.create({
      data: {
        name: cleanName,
        code: tenantCode,
        domain: cleanDomain,
        status: 'ACTIVE',
        isActive: true,
        createdBy: opUid
      }
    });

    // 2. Create Default Subscription (4-Month Term Free Trial)
    const subscription = await tx.subscription.create({
      data: {
        tenantId: tenant.id,
        planName: data.planName || '4-Month Full Term Free Trial (120 Days)',
        startDate,
        endDate,
        gracePeriodDays: 7,
        autoLock: true,
        status: 'ACTIVE',
        currency: 'USD',
        amountPaid: 0.0
      }
    });

    // 3. Create Default License Key
    const licenseKey = `GBS-LIC-${year}-${Buffer.from(`${tenant.id}_${Date.now()}`).toString('hex').slice(0, 12).toUpperCase()}`;
    await tx.license.create({
      data: {
        subscriptionId: subscription.id,
        licenseKey: licenseKey,
        expiresAt: endDate,
        isActive: true,
        maxUsers: Math.floor(maxUsers),
        maxStudents: Math.floor(maxStudents)
      }
    });

    // 4. Create Initial Administrator Account if provided
    let adminUser = null;
    if (data.adminEmail) {
      const hashedPassword = await bcrypt.hash(data.adminPassword || 'Admin123!', 10);
      adminUser = await tx.user.create({
        data: {
          tenantId: tenant.id,
          firstName: data.adminFirstName || 'Institution',
          lastName: data.adminLastName || 'Admin',
          username: String(data.adminEmail).trim().split('@')[0],
          email: String(data.adminEmail).trim().toLowerCase(),
          password: hashedPassword,
          role: 'ADMIN',
          permissions: ['all_admin_permissions', 'manage_academics', 'manage_admissions', 'verify_users']
        },
        select: {
          id: true,
          email: true,
          role: true,
          firstName: true,
          lastName: true
        }
      });
    }

    // 5. Create Audit Log Entry
    await tx.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: opUid || (adminUser ? adminUser.id : null),
        action: 'TENANT_PROVISIONED',
        module: 'TENANT_MANAGEMENT',
        details: `Enterprise Tenant '${tenant.name}' (${tenant.code}) provisioned successfully with 4-month term free trial subscription (120 days) ending ${endDate.toISOString().split('T')[0]}.`
      }
    });

    return {
      tenant,
      subscription,
      adminUser
    };
  });

  return provisionedTenant;
};

/**
 * Update Tenant Status (ACTIVE, GRACE_PERIOD, EXPIRED, SUSPENDED, LOCKED)
 */
const updateTenantStatus = async (id, status, operatorUser, reason) => {
  const tenantId = parsePositiveInt(id);
  if (!tenantId) {
    throw new AppError('Valid numeric tenant ID is required.', 400);
  }
  const cleanStatus = String(status || '').trim().toUpperCase();
  if (!ALLOWED_TENANT_STATUSES.includes(cleanStatus)) {
    throw new AppError(`Invalid tenant status. Allowed: ${ALLOWED_TENANT_STATUSES.join(', ')}.`, 400);
  }
  const targetTenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!targetTenant || targetTenant.isDeleted) {
    throw new AppError('Tenant not found.', 404);
  }

  const updatedTenant = await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      status: cleanStatus,
      isActive: cleanStatus === 'ACTIVE' || cleanStatus === 'GRACE_PERIOD'
    }
  });

  // Create Audit Log
  await prisma.auditLog.create({
    data: {
      tenantId,
      userId: safeOperatorUserId(operatorUser),
      action: `TENANT_STATUS_${cleanStatus}`,
      module: 'TENANT_MANAGEMENT',
      details: `Operator changed tenant '${targetTenant.name}' status from ${targetTenant.status} to ${cleanStatus}. Reason: ${reason || 'Operator lifecycle management'}`
    }
  });

  return updatedTenant;
};

module.exports = {
  getAllTenants,
  getTenantById,
  createTenant,
  updateTenantStatus
};