import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { DATA_DIR, db, runMigrations, UPLOADS_DIR } from './server/db.ts';
import {
  checkLoginRateLimit,
  clearFailedLogins,
  clearSessionCookie,
  generateSessionToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  mapDbUser,
  recordFailedLogin,
  requireAuth,
  requireRole,
  resetRateLimits,
  resolveSessionUser,
  sanitizeReportForRole,
  setSessionCookie,
  verifyCsrfForCookieMutation,
  verifyPassword,
  verifyTotpCode,
  type AuthenticatedRequest,
} from './server/auth.ts';
import type {
  AiPrediction,
  AuditLogEntry,
  AuthUser,
  CollectionRequest,
  NotificationEntry,
  PixelDebrisState,
  ProgressRegisterItem,
  RecyclingPoint,
  ReportImageRecord,
  ReportPriority,
  ReportSeverity,
  ReportStatus,
  ReportType,
  RoutePlan,
  RouteStop,
  StatusHistoryEntry,
  UserRole,
  Vehicle,
  WasteCategory,
  WasteReport,
} from './src/types/pixeldebris.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

runMigrations();

function ensureSamplePassphrase(): string | null {
  if (process.env.DISABLE_SAMPLE_LOGINS === 'true') return null;
  const passPath = path.resolve(DATA_DIR, 'sample-passphrase.txt');
  if (fs.existsSync(passPath)) {
    const existing = fs.readFileSync(passPath, 'utf8').trim();
    if (existing.length >= 8) return existing;
  }
  const generated = `PD-${crypto.randomBytes(4).toString('hex').toUpperCase()}!zw`;
  fs.writeFileSync(passPath, generated, { mode: 0o600 });
  const now = new Date().toISOString();
  const hashed = hashPassword(generated);
  db.prepare(
    "UPDATE users SET password_hash = ?, updated_at = ? WHERE id IN ('usr-sample-resident', 'usr-sample-crew', 'usr-sample-admin')",
  ).run(hashed, now);
  return generated;
}

ensureSamplePassphrase();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const HARARE_DEPOT = {
  name: 'Kelvin Road Municipal Works Depot',
  latitude: -17.8442,
  longitude: 31.0458,
};

const POMONA_DISPOSAL = {
  name: 'Pomona Waste Management & Recovery Facility',
  latitude: -17.7345,
  longitude: 31.0631,
};

const VALID_CATEGORIES: WasteCategory[] = [
  'Plastic',
  'Paper',
  'Cardboard',
  'Glass',
  'Metal',
  'Organic waste',
  'Electronic waste',
  'Hazardous waste',
  'General waste',
  'Mixed waste',
];

const VALID_REPORT_TYPES: ReportType[] = [
  'Illegal dumping',
  'Overflowing bins',
  'Uncollected household waste',
  'Roadside waste',
  'Electronic waste',
  'Environmental pollution',
  'Other waste-related problems',
];

const VALID_SEVERITIES: ReportSeverity[] = ['Low', 'Medium', 'High', 'Critical'];
const VALID_PRIORITIES: ReportPriority[] = ['Low', 'Medium', 'High', 'Urgent'];
const VALID_STATUSES: ReportStatus[] = [
  'Submitted',
  'Pending Review',
  'Verified',
  'Assigned',
  'In Progress',
  'Collected',
  'Resolved',
  'Rejected',
];

const ZIMBABWE_LOCATIONS = [
  { name: 'Harare CBD (Copacabana)', city: 'Harare', ward: 'Ward 6', lat: -17.8321, lng: 31.0419 },
  { name: 'Mbare, Harare', city: 'Harare', ward: 'Ward 4', lat: -17.8578, lng: 31.0365 },
  { name: 'Avondale, Harare', city: 'Harare', ward: 'Ward 7', lat: -17.8018, lng: 31.0362 },
  { name: 'Highfield (Machipisa), Harare', city: 'Harare', ward: 'Ward 25', lat: -17.8891, lng: 30.9964 },
  { name: 'Workington Industrial, Harare', city: 'Harare', ward: 'Ward 11', lat: -17.8489, lng: 31.0185 },
  { name: 'Borrowdale, Harare', city: 'Harare', ward: 'Ward 18', lat: -17.7568, lng: 31.0879 },
  { name: 'Glen View 3, Harare', city: 'Harare', ward: 'Ward 31', lat: -17.9042, lng: 30.9461 },
  { name: 'Bulawayo CBD', city: 'Bulawayo', ward: 'Ward 1', lat: -20.1569, lng: 28.5833 },
  { name: 'Nkulumane, Bulawayo', city: 'Bulawayo', ward: 'Ward 20', lat: -20.1912, lng: 28.5284 },
  { name: 'Mkoba, Gweru', city: 'Gweru', ward: 'Ward 12', lat: -19.4572, lng: 29.7689 },
  { name: 'Sakubva, Mutare', city: 'Mutare', ward: 'Ward 2', lat: -18.9858, lng: 32.6542 },
  { name: 'Mucheke, Masvingo', city: 'Masvingo', ward: 'Ward 4', lat: -20.0744, lng: 30.8286 },
  { name: 'Mbizo, Kwekwe', city: 'Kwekwe', ward: 'Ward 8', lat: -18.9281, lng: 29.8149 },
  { name: 'Chinotimba, Victoria Falls', city: 'Victoria Falls', ward: 'Ward 5', lat: -17.9329, lng: 25.8307 },
];

function cleanText(input: unknown, maxLen = 500): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function resolveOptionalPasscode(raw: string | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) return null;
  if (/^MY_[A-Z0-9_]+$/i.test(cleaned)) return null;
  if (/^(undefined|null|none|placeholder|changeme)$/i.test(cleaned)) return null;
  return cleaned;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

function priorityWeight(priority: ReportPriority, severity: ReportSeverity): number {
  if (priority === 'Urgent' || severity === 'Critical') return 0.4;
  if (priority === 'High' || severity === 'High') return 0.65;
  if (priority === 'Medium' || severity === 'Medium') return 0.85;
  return 1.0;
}

function validateImageSignature(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function writeAuditLog(
  actor: string,
  role: UserRole,
  action: string,
  entityType: string,
  entityId: string,
  detail: string,
): void {
  db.prepare(
    `INSERT INTO audit_logs (id, actor, role, action, entity_type, entity_id, detail, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `aud-${crypto.randomUUID()}`,
    actor,
    role,
    action,
    entityType,
    entityId,
    detail,
    new Date().toISOString(),
  );
}

function createNotification(
  recipientUserId: string | null,
  recipientRole: UserRole | null,
  title: string,
  message: string,
  relatedReportId: string | null,
): void {
  db.prepare(
    `INSERT INTO notifications (id, recipient_user_id, recipient_role, title, message, related_report_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run(
    `not-${crypto.randomUUID()}`,
    recipientUserId,
    recipientRole,
    title,
    message,
    relatedReportId,
    new Date().toISOString(),
  );
}

function createSessionForUser(userId: string, rememberMe: boolean): { rawToken: string; expiresAt: string } {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const ttlMs = rememberMe ? 14 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, remember_me, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    `ses-${crypto.randomUUID()}`,
    userId,
    tokenHash,
    expiresAt,
    rememberMe ? 1 : 0,
    new Date().toISOString(),
  );
  return { rawToken, expiresAt };
}

function queryStateForUser(viewer: AuthUser): PixelDebrisState {
  const rawReports = db
    .prepare('SELECT * FROM waste_reports ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];

  const allImages = db
    .prepare('SELECT * FROM report_images ORDER BY uploaded_at ASC')
    .all() as Record<string, unknown>[];

  const allPredictions = db
    .prepare('SELECT * FROM ai_predictions')
    .all() as Record<string, unknown>[];

  const usersRows = db
    .prepare('SELECT * FROM users ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];

  const teamNameById = new Map<string, string>();
  for (const u of usersRows) {
    teamNameById.set(String(u.id), String(u.full_name));
  }

  const imagesByReport = new Map<string, ReportImageRecord[]>();
  for (const img of allImages) {
    const repId = String(img.report_id);
    const list = imagesByReport.get(repId) ?? [];
    list.push({
      id: String(img.id),
      reportId: repId,
      storageUri: String(img.storage_uri),
      captureStage: img.capture_stage as ReportImageRecord['captureStage'],
      mimeType: String(img.mime_type),
      fileSizeBytes: Number(img.file_size_bytes) || 0,
      photoLat: img.photo_lat === null ? null : Number(img.photo_lat),
      photoLng: img.photo_lng === null ? null : Number(img.photo_lng),
      photoCapturedAt: img.photo_captured_at ? String(img.photo_captured_at) : null,
      photoLocationSource: String(img.photo_location_source),
      uploadedAt: String(img.uploaded_at),
    });
    imagesByReport.set(repId, list);
  }

  const predByReport = new Map<string, AiPrediction>();
  for (const p of allPredictions) {
    predByReport.set(String(p.report_id), {
      wasteCategory: p.waste_category as WasteCategory,
      reportType: p.report_type as ReportType,
      confidence: p.confidence === null ? null : Number(p.confidence),
      severity: p.severity as ReportSeverity,
      estimatedWeightKg: Number(p.estimated_weight_kg),
      recyclableFractionPct: Number(p.recyclable_fraction_pct),
      environmentalConcerns: String(p.environmental_concerns || ''),
      recommendedAction: String(p.recommended_action),
      ppeRequired: JSON.parse(String(p.ppe_required_json || '[]')) as string[],
      isHazardous: Boolean(p.is_hazardous),
      summaryEn: String(p.summary_en),
      summarySn: String(p.summary_sn),
      summaryNd: String(p.summary_nd),
      modelUsed: String(p.model_used),
      predictedAt: String(p.predicted_at),
    });
  }

  const reports: WasteReport[] = rawReports.map((r) => {
    const id = String(r.id);
    const assignedTeamId = r.assigned_team_user_id ? String(r.assigned_team_user_id) : null;
    const baseReport: WasteReport = {
      id,
      referenceCode: String(r.reference_code),
      residentId: r.resident_id ? String(r.resident_id) : null,
      reportedBy: String(r.reported_by),
      title: String(r.title),
      description: String(r.description),
      reportType: r.report_type as ReportType,
      wasteCategory: r.waste_category as WasteCategory,
      quantityEstimate: String(r.quantity_estimate),
      estimatedWeightKg: Number(r.estimated_weight_kg),
      severity: r.severity as ReportSeverity,
      priority: r.priority as ReportPriority,
      status: r.status as ReportStatus,
      rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
      city: String(r.city),
      suburb: String(r.suburb),
      ward: String(r.ward),
      landmarks: r.landmarks ? String(r.landmarks) : null,
      comments: r.comments ? String(r.comments) : null,
      photoLat: r.photo_lat === null ? null : Number(r.photo_lat),
      photoLng: r.photo_lng === null ? null : Number(r.photo_lng),
      photoCapturedAt: r.photo_captured_at ? String(r.photo_captured_at) : null,
      photoLocationSource: r.photo_location_source ? String(r.photo_location_source) : null,
      submissionLat: r.submission_lat === null ? null : Number(r.submission_lat),
      submissionLng: r.submission_lng === null ? null : Number(r.submission_lng),
      submissionAccuracyM: r.submission_accuracy_m === null ? null : Number(r.submission_accuracy_m),
      confirmedLat: Number(r.confirmed_lat),
      confirmedLng: Number(r.confirmed_lng),
      confirmedAddress: String(r.confirmed_address),
      locationConfirmedAt: String(r.location_confirmed_at),
      imageUrl: String(r.image_url),
      images: imagesByReport.get(id) ?? [],
      assignedVehicleId: r.assigned_vehicle_id ? String(r.assigned_vehicle_id) : null,
      assignedTeamUserId: assignedTeamId,
      assignedTeamName: assignedTeamId ? teamNameById.get(assignedTeamId) ?? null : null,
      routePlanId: r.route_plan_id ? String(r.route_plan_id) : null,
      collectionInstructions: r.collection_instructions ? String(r.collection_instructions) : null,
      collectionEvidenceNote: r.collection_evidence_note ? String(r.collection_evidence_note) : null,
      collectionProblemNote: r.collection_problem_note ? String(r.collection_problem_note) : null,
      aiPrediction: predByReport.get(id) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
    return sanitizeReportForRole(baseReport, viewer);
  });

  const vehicles = (db.prepare('SELECT * FROM vehicles').all() as Record<string, unknown>[]).map(
    (v): Vehicle => ({
      id: String(v.id),
      registration: String(v.registration),
      callSign: String(v.call_sign),
      type: v.type as Vehicle['type'],
      capacityKg: Number(v.capacity_kg),
      currentLoadKg: Number(v.current_load_kg),
      driverName: String(v.driver_name),
      crewSize: Number(v.crew_size),
      status: v.status as Vehicle['status'],
      depotName: String(v.depot_name),
      latitude: Number(v.latitude),
      longitude: Number(v.longitude),
    }),
  );

  const stopsRows = db
    .prepare('SELECT * FROM route_stops ORDER BY sequence_no ASC')
    .all() as Record<string, unknown>[];
  const stopsByPlan = new Map<string, RouteStop[]>();
  for (const s of stopsRows) {
    const planId = String(s.route_plan_id);
    const list = stopsByPlan.get(planId) ?? [];
    list.push({
      sequence: Number(s.sequence_no),
      reportId: String(s.report_id),
      referenceCode:
        reports.find((r) => r.id === String(s.report_id))?.referenceCode ?? String(s.report_id),
      suburb: String(s.suburb),
      confirmedAddress: String(s.confirmed_address),
      wasteCategory: s.waste_category as WasteCategory,
      priority: s.priority as ReportPriority,
      severity: s.severity as ReportSeverity,
      estimatedWeightKg: Number(s.estimated_weight_kg),
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      distanceFromPrevKm: Number(s.distance_from_prev_km),
      etaMinutes: Number(s.eta_minutes),
      completed: Boolean(s.completed),
    });
    stopsByPlan.set(planId, list);
  }

  const routePlans = (
    db.prepare('SELECT * FROM route_plans ORDER BY created_at DESC').all() as Record<string, unknown>[]
  ).map(
    (rp): RoutePlan => ({
      id: String(rp.id),
      planCode: String(rp.plan_code),
      vehicleId: String(rp.vehicle_id),
      vehicleCallSign: String(rp.vehicle_call_sign),
      depotName: String(rp.depot_name),
      depotLat: Number(rp.depot_lat),
      depotLng: Number(rp.depot_lng),
      disposalSiteName: String(rp.disposal_site_name),
      disposalLat: Number(rp.disposal_lat),
      disposalLng: Number(rp.disposal_lng),
      totalDistanceKm: Number(rp.total_distance_km),
      estimatedDurationMin: Number(rp.estimated_duration_min),
      estimatedFuelLitres: Number(rp.estimated_fuel_litres),
      totalLoadKg: Number(rp.total_load_kg),
      stops: stopsByPlan.get(String(rp.id)) ?? [],
      status: rp.status as RoutePlan['status'],
      createdAt: String(rp.created_at),
    }),
  );

  const recyclingPoints = (
    db.prepare('SELECT * FROM recycling_points').all() as Record<string, unknown>[]
  ).map(
    (pt): RecyclingPoint => ({
      id: String(pt.id),
      name: String(pt.name),
      city: String(pt.city),
      suburb: String(pt.suburb),
      acceptedCategories: JSON.parse(String(pt.accepted_categories_json || '[]')) as WasteCategory[],
      operatingHours: String(pt.operating_hours),
      latitude: Number(pt.latitude),
      longitude: Number(pt.longitude),
    }),
  );

  const collectionRequests = (
    db
      .prepare('SELECT * FROM collection_requests ORDER BY created_at DESC')
      .all() as Record<string, unknown>[]
  )
    .filter((cr) => viewer.role !== 'resident' || String(cr.requester_id) === viewer.id)
    .map(
      (cr): CollectionRequest => ({
        id: String(cr.id),
        reportId: String(cr.report_id),
        requesterId: String(cr.requester_id),
        requestedWindow: String(cr.requested_window),
        priority: cr.priority as ReportPriority,
        status: cr.status as CollectionRequest['status'],
        createdAt: String(cr.created_at),
      }),
    );

  const statusHistory = (
    db
      .prepare('SELECT * FROM status_history ORDER BY timestamp DESC LIMIT 150')
      .all() as Record<string, unknown>[]
  ).map(
    (sh): StatusHistoryEntry => ({
      id: String(sh.id),
      reportId: String(sh.report_id),
      fromStatus: sh.from_status ? (String(sh.from_status) as ReportStatus) : null,
      toStatus: String(sh.to_status) as ReportStatus,
      changedBy: String(sh.changed_by),
      role: sh.role as UserRole,
      note: String(sh.note),
      timestamp: String(sh.timestamp),
    }),
  );

  const notifications = (
    db
      .prepare(
        `SELECT * FROM notifications
         WHERE recipient_user_id = ? OR recipient_role = ?
         ORDER BY created_at DESC LIMIT 40`,
      )
      .all(viewer.id, viewer.role) as Record<string, unknown>[]
  ).map(
    (n): NotificationEntry => ({
      id: String(n.id),
      recipientUserId: n.recipient_user_id ? String(n.recipient_user_id) : null,
      recipientRole: n.recipient_role ? (String(n.recipient_role) as UserRole) : null,
      title: String(n.title),
      message: String(n.message),
      relatedReportId: n.related_report_id ? String(n.related_report_id) : null,
      isRead: Boolean(n.is_read),
      createdAt: String(n.created_at),
    }),
  );

  const auditLogs: AuditLogEntry[] =
    viewer.role === 'administrator'
      ? (
          db
            .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100')
            .all() as Record<string, unknown>[]
        ).map((a) => ({
          id: String(a.id),
          actor: String(a.actor),
          role: a.role as UserRole,
          action: String(a.action),
          entityType: String(a.entity_type),
          entityId: String(a.entity_id),
          detail: String(a.detail),
          timestamp: String(a.timestamp),
        }))
      : [];

  const progressRegister = (
    db.prepare('SELECT * FROM progress_register').all() as Record<string, unknown>[]
  ).map(
    (p): ProgressRegisterItem => ({
      id: String(p.id),
      module: String(p.module),
      capability: String(p.capability),
      status: p.status as ProgressRegisterItem['status'],
      stackAlignment: String(p.stack_alignment),
      notes: String(p.notes),
    }),
  );

  const users: AuthUser[] | undefined =
    viewer.role === 'administrator'
      ? (usersRows as unknown as Parameters<typeof mapDbUser>[0][]).map(mapDbUser)
      : undefined;

  return {
    reports,
    vehicles,
    routePlans,
    recyclingPoints,
    collectionRequests,
    statusHistory,
    notifications,
    auditLogs,
    feedback: [],
    progressRegister,
    users,
  };
}

async function startServer() {
  resetRateLimits();
  const app = express();
  app.set('trust proxy', 1);

  // Top-level CORS & Preflight handling for all environments
  app.use((req, res, next) => {
    const origin = (req.headers.origin as string | undefined) || '*';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept, Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  app.use(express.json({ limit: '16mb' }));

  // ---------------------------------------------------------------------------
  // Health & Auth Status
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'PixelDebris API', timezone: 'Africa/Harare' });
  });

  app.get('/api/auth/status', (req, res) => {
    const adminRow = db
      .prepare("SELECT id FROM users WHERE role = 'administrator' LIMIT 1")
      .get() as { id: string } | undefined;
    const fleetOptions = db
      .prepare('SELECT id, call_sign, type FROM vehicles ORDER BY call_sign ASC')
      .all() as { id: string; call_sign: string; type: string }[];
    const sampleLoginsEnabled = process.env.DISABLE_SAMPLE_LOGINS !== 'true';
    const samplePassword = ensureSamplePassphrase();
    const sampleAccounts = sampleLoginsEnabled
      ? (
          db
            .prepare(
              `SELECT role, full_name, email, employee_id, city
               FROM users
               WHERE id IN ('usr-sample-resident', 'usr-sample-crew', 'usr-sample-admin')
                 AND is_active = 1`,
            )
            .all() as {
            role: UserRole;
            full_name: string;
            email: string;
            employee_id: string | null;
            city: string | null;
          }[]
        ).map((u) => ({
          role: u.role,
          fullName: u.full_name,
          email: u.email,
          employeeId: u.employee_id,
          city: u.city,
          samplePassword: samplePassword ?? undefined,
        }))
      : [];
    const resolved = resolveSessionUser(req);
    res.json({
      adminConfigured: Boolean(adminRow),
      requiresBootstrapPasscode: Boolean(resolveOptionalPasscode(process.env.ADMIN_BOOTSTRAP_PASSCODE)),
      requiresTeamPasscode: Boolean(resolveOptionalPasscode(process.env.COLLECTION_TEAM_PASSCODE)),
      sampleLoginsEnabled,
      sampleAccounts,
      fleetOptions: fleetOptions.map((v) => ({
        id: v.id,
        callSign: v.call_sign,
        type: v.type,
      })),
      authenticated: Boolean(resolved),
      user: resolved?.user ?? null,
    });
  });

  // One-time first-run Administrator bootstrap (also supports optional passcode when set)
  app.post('/api/auth/bootstrap-admin', (req, res) => {
    try {
      const existingAdmin = db
        .prepare("SELECT id FROM users WHERE role = 'administrator' LIMIT 1")
        .get();
      if (existingAdmin) {
        return res.status(403).json({
          error: 'An administrator account already exists. Please use Administrator Registration or sign in.',
        });
      }

      const body = req.body ?? {};
      const fullName = cleanText(body.fullName, 80);
      const email = cleanText(body.email, 120).toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';
      const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
      const bootstrapPasscode =
        typeof body.bootstrapPasscode === 'string' ? body.bootstrapPasscode : '';

      const envPasscode = resolveOptionalPasscode(process.env.ADMIN_BOOTSTRAP_PASSCODE);
      if (envPasscode && bootstrapPasscode !== envPasscode) {
        return res.status(403).json({ error: 'Invalid administrator setup passcode.' });
      }

      if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Valid full name and administrator email are required.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Passwords do not match.' });
      }

      const emailTaken = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
      if (emailTaken) {
        return res.status(409).json({ error: 'That email address is already registered.' });
      }

      const now = new Date().toISOString();
      const adminId = `usr-${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO users (id, full_name, email, employee_id, phone, password_hash, role, city, ward, mfa_enabled, is_active, created_at, updated_at)
         VALUES (?, ?, ?, NULL, NULL, ?, 'administrator', 'Harare', 'Headquarters', 0, 1, ?, ?)`,
      ).run(adminId, fullName, email, hashPassword(password), now, now);

      writeAuditLog(fullName, 'administrator', 'BOOTSTRAP_ADMIN', 'User', adminId, `Initial administrator account claimed for ${email}.`);

      const { rawToken, expiresAt } = createSessionForUser(adminId, false);
      setSessionCookie(res, rawToken, false);
      const row = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(adminId) as unknown as Parameters<typeof mapDbUser>[0];
      return res.status(201).json({
        token: rawToken,
        expiresAt,
        user: mapDbUser(row),
      });
    } catch (err: unknown) {
      console.error('Bootstrap admin error:', err);
      return res.status(500).json({ error: 'Unable to complete administrator setup. Please try again.' });
    }
  });

  // Administrator Portal registration (open when ADMIN_BOOTSTRAP_PASSCODE is unset, or gated by passcode)
  app.post('/api/auth/register-admin', (req, res) => {
    try {
      const body = req.body ?? {};
      const fullName = cleanText(body.fullName, 80);
      const email = cleanText(body.email, 120).toLowerCase();
      const phone = cleanText(body.phone, 30) || null;
      const city = cleanText(body.city, 60) || 'Harare';
      const ward = cleanText(body.ward, 40) || 'Headquarters';
      const password = typeof body.password === 'string' ? body.password : '';
      const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
      const rememberMe = Boolean(body.rememberMe);
      const bootstrapPasscode =
        typeof body.bootstrapPasscode === 'string' ? body.bootstrapPasscode : '';

      const envPasscode = resolveOptionalPasscode(process.env.ADMIN_BOOTSTRAP_PASSCODE);
      if (envPasscode && bootstrapPasscode !== envPasscode) {
        return res.status(403).json({ error: 'Invalid administrator authorisation passcode.' });
      }

      if (!fullName || fullName.length < 2) {
        return res.status(400).json({ error: 'Please enter the administrator full name.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid administrator email address.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must contain at least 8 characters.' });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and confirmation do not match.' });
      }

      const emailTaken = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as
        | (Parameters<typeof mapDbUser>[0] & { password_hash: string })
        | undefined;
      if (emailTaken) {
        if (verifyPassword(password, emailTaken.password_hash)) {
          const now = new Date().toISOString();
          db.prepare(
            `UPDATE users SET role = 'administrator', full_name = ?, phone = COALESCE(?, phone), city = ?, ward = ?, updated_at = ? WHERE id = ?`,
          ).run(fullName, phone, city, ward, now, emailTaken.id);
          writeAuditLog(
            fullName,
            'administrator',
            'ADMIN_UPGRADE',
            'User',
            emailTaken.id,
            `User account ${email} confirmed and upgraded to administrator.`,
          );
          const { rawToken, expiresAt } = createSessionForUser(emailTaken.id, rememberMe);
          setSessionCookie(res, rawToken, rememberMe);
          const row = db
            .prepare('SELECT * FROM users WHERE id = ?')
            .get(emailTaken.id) as unknown as Parameters<typeof mapDbUser>[0];
          return res.status(200).json({
            token: rawToken,
            expiresAt,
            user: mapDbUser(row),
            notice: 'Your account was verified and granted full Administrator privileges.',
          });
        }
        return res.status(409).json({
          error:
            'An account with this email already exists. Enter your existing password to claim Administrator access, or sign in.',
        });
      }

      const now = new Date().toISOString();
      const adminId = `usr-${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO users (id, full_name, email, employee_id, phone, password_hash, role, city, ward, mfa_enabled, is_active, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, 'administrator', ?, ?, 0, 1, ?, ?)`,
      ).run(adminId, fullName, email, phone, hashPassword(password), city, ward, now, now);

      writeAuditLog(
        fullName,
        'administrator',
        'ADMIN_REGISTER',
        'User',
        adminId,
        `Administrator registered via Administration Portal (${email}).`,
      );
      createNotification(
        null,
        'administrator',
        'New Administrator Account Registered',
        `${fullName} (${email}) registered on the Administration Portal.`,
        null,
      );

      const { rawToken, expiresAt } = createSessionForUser(adminId, rememberMe);
      setSessionCookie(res, rawToken, rememberMe);
      const row = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(adminId) as unknown as Parameters<typeof mapDbUser>[0];
      return res.status(201).json({
        token: rawToken,
        expiresAt,
        user: mapDbUser(row),
      });
    } catch (err: unknown) {
      console.error('Admin registration error:', err);
      const msg = err instanceof Error && err.message.includes('UNIQUE')
        ? 'An account with this email already exists.'
        : 'Unable to complete administrator registration. Please try again.';
      return res.status(err instanceof Error && err.message.includes('UNIQUE') ? 409 : 500).json({
        error: msg,
      });
    }
  });

  // Collection Team Portal registration
  app.post('/api/auth/register-collection-team', (req, res) => {
    try {
      const body = req.body ?? {};
      const fullName = cleanText(body.fullName, 80);
      const email = cleanText(body.email, 120).toLowerCase();
      const employeeId = cleanText(body.employeeId, 30).toUpperCase();
      const phone = cleanText(body.phone, 30) || null;
      const city = cleanText(body.city, 60) || 'Harare';
      const ward = cleanText(body.ward, 40) || null;
      const requestedVehicleId = cleanText(body.assignedVehicleId, 40) || null;
      const password = typeof body.password === 'string' ? body.password : '';
      const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
      const rememberMe = Boolean(body.rememberMe);
      const teamPasscode = typeof body.teamPasscode === 'string' ? body.teamPasscode : '';

      const envTeamPasscode = resolveOptionalPasscode(process.env.COLLECTION_TEAM_PASSCODE);
      if (envTeamPasscode && teamPasscode !== envTeamPasscode) {
        return res.status(403).json({ error: 'Invalid collection team authorisation passcode.' });
      }

      if (!fullName || fullName.length < 2) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (!employeeId || !/^[A-Z0-9-]{3,30}$/.test(employeeId)) {
        return res.status(400).json({
          error: 'Employee ID is required (3–30 letters, numbers, or hyphens, e.g. CREW-001).',
        });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must contain at least 8 characters.' });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and confirmation do not match.' });
      }

      const dup = db
        .prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(employee_id) = ?')
        .get(email, employeeId.toLowerCase()) as
        | (Parameters<typeof mapDbUser>[0] & { password_hash: string })
        | undefined;
      if (dup) {
        if (dup.email.toLowerCase() === email && verifyPassword(password, dup.password_hash)) {
          const now = new Date().toISOString();
          let linkedVehId: string | null = null;
          if (requestedVehicleId) {
            const veh = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(requestedVehicleId) as
              | { id: string }
              | undefined;
            if (veh) linkedVehId = veh.id;
          }
          db.prepare(
            `UPDATE users SET role = 'collection_team', employee_id = ?, assigned_vehicle_id = COALESCE(?, assigned_vehicle_id), updated_at = ? WHERE id = ?`,
          ).run(employeeId, linkedVehId, now, dup.id);
          writeAuditLog(
            fullName,
            'collection_team',
            'COLLECTION_TEAM_UPGRADE',
            'User',
            dup.id,
            `User account ${email} joined collection team (Employee ID: ${employeeId}).`,
          );
          const { rawToken, expiresAt } = createSessionForUser(dup.id, rememberMe);
          setSessionCookie(res, rawToken, rememberMe);
          const row = db
            .prepare('SELECT * FROM users WHERE id = ?')
            .get(dup.id) as unknown as Parameters<typeof mapDbUser>[0];
          return res.status(200).json({
            token: rawToken,
            expiresAt,
            user: mapDbUser(row),
            notice: 'Your account was verified and assigned to the Collection Team.',
          });
        }
        return res.status(409).json({ error: 'Email or Employee ID is already registered.' });
      }

      let validVehicleId: string | null = null;
      if (requestedVehicleId) {
        const veh = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(requestedVehicleId) as
          | { id: string }
          | undefined;
        if (veh) validVehicleId = veh.id;
      }

      const now = new Date().toISOString();
      const userId = `usr-${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO users (id, full_name, email, employee_id, phone, password_hash, role, city, ward, assigned_vehicle_id, mfa_enabled, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'collection_team', ?, ?, ?, 0, 1, ?, ?)`,
      ).run(
        userId,
        fullName,
        email,
        employeeId,
        phone,
        hashPassword(password),
        city,
        ward,
        validVehicleId,
        now,
        now,
      );

      writeAuditLog(
        fullName,
        'collection_team',
        'COLLECTION_TEAM_REGISTER',
        'User',
        employeeId,
        `Collection team account registered (${email}, Employee ID: ${employeeId}).`,
      );
      createNotification(
        null,
        'administrator',
        'New Collection Crew Registered',
        `${fullName} (${employeeId}) joined the Collection Team Portal.`,
        null,
      );

      const { rawToken, expiresAt } = createSessionForUser(userId, rememberMe);
      setSessionCookie(res, rawToken, rememberMe);
      const row = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(userId) as unknown as Parameters<typeof mapDbUser>[0];
      return res.status(201).json({
        token: rawToken,
        expiresAt,
        user: mapDbUser(row),
      });
    } catch (err: unknown) {
      console.error('Collection team registration error:', err);
      const isConflict = err instanceof Error && err.message.includes('UNIQUE');
      return res.status(isConflict ? 409 : 500).json({
        error: isConflict
          ? 'Email or Employee ID is already registered.'
          : 'Unable to complete collection team registration. Please try again.',
      });
    }
  });

  // Resident-only public registration
  app.post('/api/auth/register', (req, res) => {
    try {
      const body = req.body ?? {};
      const fullName = cleanText(body.fullName, 80);
      const email = cleanText(body.email, 120).toLowerCase();
      const phone = cleanText(body.phone, 30) || null;
      const city = cleanText(body.city, 60) || 'Harare';
      const ward = cleanText(body.ward, 40) || null;
      const password = typeof body.password === 'string' ? body.password : '';
      const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
      const rememberMe = Boolean(body.rememberMe);

      if (!fullName || fullName.length < 2) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must contain at least 8 characters.' });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and confirmation do not match.' });
      }

      const existing = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as
        | (Parameters<typeof mapDbUser>[0] & { password_hash: string })
        | undefined;
      if (existing) {
        if (verifyPassword(password, existing.password_hash)) {
          const { rawToken, expiresAt } = createSessionForUser(existing.id, rememberMe);
          setSessionCookie(res, rawToken, rememberMe);
          return res.status(200).json({
            token: rawToken,
            expiresAt,
            user: mapDbUser(existing),
            notice: 'Signed in with existing verified account.',
          });
        }
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in or use a different email.' });
      }

      const now = new Date().toISOString();
      const userId = `usr-${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO users (id, full_name, email, employee_id, phone, password_hash, role, city, ward, mfa_enabled, is_active, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, 'resident', ?, ?, 0, 1, ?, ?)`,
      ).run(userId, fullName, email, phone, hashPassword(password), city, ward, now, now);

      writeAuditLog(fullName, 'resident', 'RESIDENT_REGISTER', 'User', userId, `Resident registered (${email}).`);

      const { rawToken, expiresAt } = createSessionForUser(userId, rememberMe);
      setSessionCookie(res, rawToken, rememberMe);
      const row = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(userId) as unknown as Parameters<typeof mapDbUser>[0];
      return res.status(201).json({
        token: rawToken,
        expiresAt,
        user: mapDbUser(row),
      });
    } catch (err: unknown) {
      console.error('Resident registration error:', err);
      const isConflict = err instanceof Error && err.message.includes('UNIQUE');
      return res.status(isConflict ? 409 : 500).json({
        error: isConflict
          ? 'An account with this email already exists.'
          : 'Unable to complete resident registration. Please try again.',
      });
    }
  });

  // Unified 3-role login with rate limiting and strict server-side portal enforcement
  app.post('/api/auth/login', (req, res) => {
    try {
      const body = req.body ?? {};
      const identifier = cleanText(body.identifier, 120).toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';
      const expectedPortal = body.expectedPortal as UserRole;
      const rememberMe = Boolean(body.rememberMe);
      const mfaCode = typeof body.mfaCode === 'string' ? body.mfaCode.trim() : '';

      if (!['resident', 'collection_team', 'administrator'].includes(expectedPortal)) {
        return res.status(400).json({ error: 'Invalid login portal selected.' });
      }
      if (!identifier || !password) {
        return res.status(400).json({ error: 'Email/Employee ID and password are required.' });
      }

      const rateKey = `${req.ip || 'unknown'}:${identifier}`;
      const limitStatus = checkLoginRateLimit(rateKey);
      if (!limitStatus.allowed) {
        return res.status(429).json({
          error: `Too many failed sign-in attempts. Try again in ${limitStatus.retryAfterSec} seconds.`,
        });
      }

      const userRow = db
        .prepare(
          `SELECT * FROM users
           WHERE LOWER(email) = ? OR LOWER(employee_id) = ?
           LIMIT 1`,
        )
        .get(identifier, identifier) as
        | (Parameters<typeof mapDbUser>[0] & { password_hash: string; mfa_secret: string | null })
        | undefined;

      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        recordFailedLogin(rateKey);
        return res.status(401).json({ error: 'Incorrect credentials. Please verify your details and try again.' });
      }

      if (!userRow.is_active) {
        return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      }

      // Server-side role enforcement: portal selection NEVER grants privileges beyond the account's assigned role.
      // If user is administrator, they have full system access across all portals.
      // If user selected a different portal card, sign them in cleanly to their authorized role.
      let notice: string | undefined;
      if (userRow.role !== expectedPortal) {
        if (userRow.role === 'administrator') {
          notice = 'Signed in with full Administrator permissions.';
        } else {
          notice = `Signed in successfully as a ${userRow.role.replace('_', ' ')}. You have been directed to your authorized dashboard.`;
        }
      }

      if (userRow.role === 'administrator' && userRow.mfa_enabled && userRow.mfa_secret) {
        if (!mfaCode) {
          return res.status(200).json({ mfaRequired: true });
        }
        if (!verifyTotpCode(userRow.mfa_secret, mfaCode)) {
          recordFailedLogin(rateKey);
          return res.status(401).json({ error: 'Invalid 6-digit authentication code.' });
        }
      }

      clearFailedLogins(rateKey);
      const { rawToken, expiresAt } = createSessionForUser(userRow.id, rememberMe);
      setSessionCookie(res, rawToken, rememberMe);

      writeAuditLog(userRow.full_name, userRow.role, 'USER_LOGIN', 'User', userRow.id, `Signed into ${expectedPortal} portal.`);

      return res.json({
        token: rawToken,
        expiresAt,
        user: mapDbUser(userRow),
        notice,
      });
    } catch (err: unknown) {
      console.error('Login error:', err);
      return res.status(500).json({ error: 'Unable to verify credentials right now. Please try again.' });
    }
  });

  // One-click sample login for evaluating Resident, Collection Team, and Administrator portals
  app.post('/api/auth/sample-login', (req, res) => {
    try {
      if (process.env.DISABLE_SAMPLE_LOGINS === 'true') {
        return res.status(403).json({ error: 'Sample portal logins are disabled in this deployment.' });
      }
      const role = req.body?.role as UserRole;
      const sampleIdByRole: Record<UserRole, string> = {
        resident: 'usr-sample-resident',
        collection_team: 'usr-sample-crew',
        administrator: 'usr-sample-admin',
      };
      const targetId = sampleIdByRole[role];
      if (!targetId) {
        return res.status(400).json({ error: 'Invalid sample role requested.' });
      }
      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1 LIMIT 1')
        .get(targetId) as Parameters<typeof mapDbUser>[0] | undefined;
      if (!userRow) {
        return res.status(404).json({ error: 'Sample account is not available or has been deactivated.' });
      }

      const { rawToken, expiresAt } = createSessionForUser(userRow.id, false);
      setSessionCookie(res, rawToken, false);
      writeAuditLog(
        userRow.full_name,
        userRow.role,
        'SAMPLE_PORTAL_LOGIN',
        'User',
        userRow.id,
        `Evaluated ${role} portal using seeded sample profile.`,
      );
      return res.json({
        token: rawToken,
        expiresAt,
        user: mapDbUser(userRow),
      });
    } catch (err: unknown) {
      console.error('Sample login error:', err);
      return res.status(500).json({ error: 'Unable to launch sample session. Please try again.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const resolved = resolveSessionUser(req);
    if (resolved) {
      if (resolved.viaCookie && !verifyCsrfForCookieMutation(req)) {
        return res.status(403).json({ error: 'CSRF check failed.' });
      }
      db.prepare('DELETE FROM sessions WHERE id = ?').run(resolved.sessionId);
      writeAuditLog(resolved.user.fullName, resolved.user.role, 'USER_LOGOUT', 'User', resolved.user.id, 'User signed out cleanly.');
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  // Password Reset Request & Completion
  app.post('/api/auth/forgot-password', (req, res) => {
    try {
      const identifier = cleanText(req.body?.identifier, 120).toLowerCase();
      if (!identifier) {
        return res.status(400).json({ error: 'Please enter your registered email or employee ID.' });
      }

      const userRow = db
        .prepare('SELECT id, role, email FROM users WHERE LOWER(email) = ? OR LOWER(employee_id) = ? LIMIT 1')
        .get(identifier, identifier) as { id: string; role: UserRole; email: string } | undefined;

      let resetCode: string | undefined;
      if (userRow) {
        resetCode = crypto.randomBytes(4).toString('hex').toUpperCase();
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO password_resets (id, user_id, token_hash, expires_at, used_at, issued_by, created_at)
           VALUES (?, ?, ?, ?, NULL, 'self_request', ?)`,
        ).run(`rst-${crypto.randomUUID()}`, userRow.id, hashToken(resetCode), expiresAt, new Date().toISOString());
      }

      return res.json({
        ok: true,
        smtpConfigured: false,
        resetCode: resetCode,
        message: resetCode
          ? `Password recovery code generated (${resetCode}). Use this code below to set your new password immediately.`
          : 'Password recovery request logged.',
      });
    } catch (err: unknown) {
      console.error('Forgot password error:', err);
      return res.status(500).json({ error: 'Unable to log password recovery request right now.' });
    }
  });

  app.post('/api/auth/reset-password', (req, res) => {
    try {
      const body = req.body ?? {};
      const identifier = cleanText(body.identifier, 120).toLowerCase();
      const resetCode = cleanText(body.resetCode, 32).toUpperCase();
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

      if (!identifier || !resetCode || newPassword.length < 8 || newPassword !== confirmPassword) {
        return res.status(400).json({
          error: 'Valid account identifier, reset code, and matching 8+ character passwords are required.',
        });
      }

      const userRow = db
        .prepare('SELECT id, full_name, role FROM users WHERE LOWER(email) = ? OR LOWER(employee_id) = ? LIMIT 1')
        .get(identifier, identifier) as { id: string; full_name: string; role: UserRole } | undefined;
      if (!userRow) {
        return res.status(400).json({ error: 'Invalid reset request.' });
      }

      const tokenRow = db
        .prepare(
          `SELECT id, expires_at FROM password_resets
           WHERE user_id = ? AND token_hash = ? AND used_at IS NULL
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(userRow.id, hashToken(resetCode)) as { id: string; expires_at: string } | undefined;

      if (!tokenRow || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Reset code is invalid or has expired.' });
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        hashPassword(newPassword),
        now,
        userRow.id,
      );
      db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(now, tokenRow.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);

      writeAuditLog(userRow.full_name, userRow.role, 'PASSWORD_RESET', 'User', userRow.id, 'Password updated using reset code.');
      return res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
    } catch (err: unknown) {
      console.error('Reset password error:', err);
      return res.status(500).json({ error: 'Unable to reset password right now. Please try again.' });
    }
  });

  // Administrator optional TOTP MFA setup
  app.post('/api/auth/mfa/setup', requireAuth, requireRole('administrator'), (req: AuthenticatedRequest, res) => {
    const secret = generateTotpSecret();
    db.prepare('UPDATE users SET mfa_secret = ?, updated_at = ? WHERE id = ?').run(
      secret,
      new Date().toISOString(),
      req.authUser!.id,
    );
    const otpauthUri = `otpauth://totp/PixelDebris:${encodeURIComponent(req.authUser!.email)}?secret=${secret}&issuer=PixelDebris`;
    return res.json({ secret, otpauthUri });
  });

  app.post('/api/auth/mfa/verify', requireAuth, requireRole('administrator'), (req: AuthenticatedRequest, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const enable = req.body?.enable !== false;
    const row = db
      .prepare('SELECT mfa_secret FROM users WHERE id = ?')
      .get(req.authUser!.id) as { mfa_secret: string | null } | undefined;

    if (!enable) {
      db.prepare('UPDATE users SET mfa_enabled = 0, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        req.authUser!.id,
      );
      return res.json({ mfaEnabled: false });
    }

    if (!row?.mfa_secret || !verifyTotpCode(row.mfa_secret, code)) {
      return res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    }

    db.prepare('UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      req.authUser!.id,
    );
    writeAuditLog(req.authUser!.fullName, 'administrator', 'MFA_ENABLED', 'User', req.authUser!.id, 'Enabled TOTP MFA for administrator account.');
    return res.json({ mfaEnabled: true });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const fullName = cleanText(req.body?.fullName, 80);
      const phone = cleanText(req.body?.phone, 30) || null;
      const city = cleanText(req.body?.city, 60) || 'Harare';
      const ward = cleanText(req.body?.ward, 40) || null;
      if (!fullName) {
        return res.status(400).json({ error: 'Full name is required.' });
      }
      db.prepare(
        'UPDATE users SET full_name = ?, phone = ?, city = ?, ward = ?, updated_at = ? WHERE id = ?',
      ).run(fullName, phone, city, ward, new Date().toISOString(), req.authUser!.id);
      const row = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(req.authUser!.id) as unknown as Parameters<typeof mapDbUser>[0];
      return res.json({ user: mapDbUser(row) });
    } catch (err: unknown) {
      console.error('Profile update error:', err);
      return res.status(500).json({ error: 'Unable to update profile settings.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Secure File Upload & Retrieval (EXIF stripped on client + magic-byte checked on server)
  // ---------------------------------------------------------------------------
  app.post('/api/uploads/image', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const dataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
      const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Only valid JPEG, PNG, or WebP images are permitted.' });
      }
      const mimeType = match[1];
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 5 * 1024 * 1024) {
        return res.status(413).json({ error: 'Uploaded image exceeds the 5 MB limit.' });
      }
      if (!validateImageSignature(buffer, mimeType)) {
        return res.status(400).json({ error: 'File contents do not match a valid JPEG, PNG, or WebP image.' });
      }

      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
      const filename = `img-${crypto.randomUUID()}.${ext}`;
      const resolved = path.resolve(UPLOADS_DIR, filename);
      if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload path.' });
      }

      fs.writeFileSync(resolved, buffer);
      return res.status(201).json({
        storageUri: `/api/uploads/${filename}`,
        mimeType,
        fileSizeBytes: buffer.length,
      });
    } catch (err: unknown) {
      console.error('Image upload error:', err);
      return res.status(500).json({ error: 'Unable to store uploaded photograph.' });
    }
  });

  app.get('/api/uploads/:filename', requireAuth, (req: AuthenticatedRequest, res) => {
    const safeName = path.basename(req.params.filename);
    const resolved = path.resolve(UPLOADS_DIR, safeName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Photograph not found.' });
    }
    return res.sendFile(resolved);
  });

  // ---------------------------------------------------------------------------
  // Geocoding & Reverse Geocoding (OpenStreetMap Nominatim + Zimbabwe fallback)
  // ---------------------------------------------------------------------------
  app.get('/api/geocode/search', requireAuth, async (req, res) => {
    const query = cleanText(req.query.q, 120);
    if (!query) {
      return res.json({ results: ZIMBABWE_LOCATIONS });
    }

    const localMatches = ZIMBABWE_LOCATIONS.filter(
      (loc) =>
        loc.name.toLowerCase().includes(query.toLowerCase()) ||
        loc.city.toLowerCase().includes(query.toLowerCase()),
    );

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=zw&limit=5&q=${encodeURIComponent(query)}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'PixelDebris-Zimbabwe/2.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const items = (await resp.json()) as {
          display_name: string;
          lat: string;
          lon: string;
        }[];
        const nominatimResults = items.map((i) => ({
          name: i.display_name,
          city: 'Zimbabwe',
          ward: 'Map Search',
          lat: Number(i.lat),
          lng: Number(i.lon),
        }));
        return res.json({ results: [...nominatimResults, ...localMatches].slice(0, 8) });
      }
    } catch {
      // Fallback gracefully to local Zimbabwe location directory
    }
    return res.json({ results: localMatches });
  });

  app.get('/api/geocode/reverse', requireAuth, async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid coordinates required.' });
    }

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'PixelDebris-Zimbabwe/2.0' },
        signal: AbortSignal.timeout(3500),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          display_name?: string;
          address?: {
            road?: string;
            suburb?: string;
            neighbourhood?: string;
            city?: string;
            town?: string;
          };
        };
        if (data.display_name) {
          return res.json({
            address: data.display_name,
            suburb:
              data.address?.suburb ||
              data.address?.neighbourhood ||
              data.address?.road ||
              'Zimbabwe',
            city: data.address?.city || data.address?.town || 'Harare',
            source: 'OpenStreetMap Nominatim',
          });
        }
      }
    } catch {
      // Fall back to nearest Zimbabwe city/suburb
    }

    let nearest = ZIMBABWE_LOCATIONS[0];
    let minD = Number.POSITIVE_INFINITY;
    for (const loc of ZIMBABWE_LOCATIONS) {
      const d = haversineKm(lat, lng, loc.lat, loc.lng);
      if (d < minD) {
        minD = d;
        nearest = loc;
      }
    }

    return res.json({
      address: `Near ${nearest.name} (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      suburb: nearest.name.split(',')[0],
      city: nearest.city,
      source: 'Zimbabwe Spatial Fallback',
    });
  });

  // ---------------------------------------------------------------------------
  // Operational State & Waste Reporting
  // ---------------------------------------------------------------------------
  app.get('/api/state', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(queryStateForUser(req.authUser!));
    } catch (err: unknown) {
      console.error('Query state error:', err);
      res.status(500).json({ error: 'Unable to load operational dashboard state.' });
    }
  });

  app.post('/api/reports', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
    const idempotencyKey = cleanText(body.idempotencyKey, 80) || null;
    if (idempotencyKey) {
      const duplicate = db
        .prepare('SELECT id, reference_code FROM waste_reports WHERE idempotency_key = ?')
        .get(idempotencyKey) as { id: string; reference_code: string } | undefined;
      if (duplicate) {
        return res.status(200).json({
          duplicatePrevented: true,
          reportId: duplicate.id,
          referenceCode: duplicate.reference_code,
          state: queryStateForUser(req.authUser!),
        });
      }
    }

    const title = cleanText(body.title, 150);
    const description = cleanText(body.description, 1000);
    const confirmedLat = Number(body.confirmedLat);
    const confirmedLng = Number(body.confirmedLng);
    const confirmedAddress = cleanText(body.confirmedAddress, 240);

    if (!title || !Number.isFinite(confirmedLat) || !Number.isFinite(confirmedLng)) {
      return res.status(400).json({ error: 'Report title and confirmed waste coordinates are required.' });
    }

    const reportType: ReportType = VALID_REPORT_TYPES.includes(body.reportType)
      ? body.reportType
      : 'Illegal dumping';
    const wasteCategory: WasteCategory = VALID_CATEGORIES.includes(body.wasteCategory)
      ? body.wasteCategory
      : 'Mixed waste';
    const severity: ReportSeverity = VALID_SEVERITIES.includes(body.severity)
      ? body.severity
      : 'Medium';
    const priority: ReportPriority = VALID_PRIORITIES.includes(body.priority)
      ? body.priority
      : 'Medium';

    const quantityEstimate = cleanText(body.quantityEstimate, 80) || 'Medium load';
    const estimatedWeightKg = Math.max(5, Math.min(25000, Number(body.estimatedWeightKg) || 120));
    const city = cleanText(body.city, 60) || 'Harare';
    const suburb = cleanText(body.suburb, 80) || 'Harare CBD';
    const ward = cleanText(body.ward, 40) || 'Ward 1';
    const landmarks = cleanText(body.landmarks, 180) || null;
    const comments = cleanText(body.comments, 400) || null;

    const photoLat = Number.isFinite(Number(body.photoLat)) && body.photoLat !== null ? Number(body.photoLat) : null;
    const photoLng = Number.isFinite(Number(body.photoLng)) && body.photoLng !== null ? Number(body.photoLng) : null;
    const photoCapturedAt = cleanText(body.photoCapturedAt, 60) || null;
    const photoLocationSource = cleanText(body.photoLocationSource, 80) || 'Original photograph location unavailable';

    const submissionLat =
      Number.isFinite(Number(body.submissionLat)) && body.submissionLat !== null
        ? Number(body.submissionLat)
        : null;
    const submissionLng =
      Number.isFinite(Number(body.submissionLng)) && body.submissionLng !== null
        ? Number(body.submissionLng)
        : null;
    const submissionAccuracyM =
      Number.isFinite(Number(body.submissionAccuracyM)) && body.submissionAccuracyM !== null
        ? Number(body.submissionAccuracyM)
        : null;

    const imagesInput = Array.isArray(body.images) ? body.images : [];
    const primaryImageUrl =
      imagesInput[0]?.storageUri &&
      (String(imagesInput[0].storageUri).startsWith('/api/uploads/') ||
        String(imagesInput[0].storageUri).startsWith('/src/assets/images/'))
        ? String(imagesInput[0].storageUri)
        : '/src/assets/images/waste_plastic_bottles_dump_1796330402240.jpg';

    const now = new Date().toISOString();
    const reportId = `rep-${crypto.randomUUID()}`;
    const existingCodes = db
      .prepare("SELECT reference_code FROM waste_reports WHERE reference_code LIKE 'PD-ZWE-2026-%'")
      .all() as { reference_code: string }[];
    let maxSeq = 13;
    for (const row of existingCodes) {
      const n = Number.parseInt(row.reference_code.replace('PD-ZWE-2026-', ''), 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
    const seq = String(maxSeq + 1).padStart(3, '0');
    const referenceCode = `PD-ZWE-2026-${seq}`;

    db.exec('BEGIN;');
    try {
      db.prepare(
        `INSERT INTO waste_reports (
          id, reference_code, resident_id, reported_by, title, description, report_type, waste_category,
          quantity_estimate, estimated_weight_kg, severity, priority, status, city, suburb, ward,
          landmarks, comments, photo_lat, photo_lng, photo_captured_at, photo_location_source,
          submission_lat, submission_lng, submission_accuracy_m,
          confirmed_lat, confirmed_lng, confirmed_address, location_confirmed_at,
          image_url, idempotency_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        reportId,
        referenceCode,
        req.authUser!.id,
        req.authUser!.fullName,
        title,
        description || 'Waste report submitted via PixelDebris.',
        reportType,
        wasteCategory,
        quantityEstimate,
        estimatedWeightKg,
        severity,
        priority,
        city,
        suburb,
        ward,
        landmarks,
        comments,
        photoLat,
        photoLng,
        photoCapturedAt,
        photoLocationSource,
        submissionLat,
        submissionLng,
        submissionAccuracyM,
        confirmedLat,
        confirmedLng,
        confirmedAddress || `${suburb}, ${city}`,
        now,
        primaryImageUrl,
        idempotencyKey,
        now,
        now,
      );

      for (const img of imagesInput.slice(0, 6)) {
        const uri = typeof img?.storageUri === 'string' ? img.storageUri : '';
        if (!uri.startsWith('/api/uploads/') && !uri.startsWith('/src/assets/images/')) continue;
        db.prepare(
          `INSERT INTO report_images (
            id, report_id, storage_uri, capture_stage, mime_type, file_size_bytes,
            photo_lat, photo_lng, photo_captured_at, photo_location_source, uploaded_at
          ) VALUES (?, ?, ?, 'initial', ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          `img-${crypto.randomUUID()}`,
          reportId,
          uri,
          cleanText(img.mimeType, 40) || 'image/jpeg',
          Number(img.fileSizeBytes) || 0,
          Number.isFinite(Number(img.photoLat)) && img.photoLat !== null ? Number(img.photoLat) : null,
          Number.isFinite(Number(img.photoLng)) && img.photoLng !== null ? Number(img.photoLng) : null,
          cleanText(img.photoCapturedAt, 60) || null,
          cleanText(img.photoLocationSource, 80) || 'Original photograph location unavailable',
          now,
        );
      }

      if (body.aiPrediction && typeof body.aiPrediction === 'object') {
        const pred = body.aiPrediction as AiPrediction;
        db.prepare(
          `INSERT INTO ai_predictions (
            id, report_id, waste_category, report_type, confidence, severity, estimated_weight_kg,
            recyclable_fraction_pct, environmental_concerns, recommended_action, ppe_required_json,
            is_hazardous, summary_en, summary_sn, summary_nd, model_used, predicted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          `pred-${crypto.randomUUID()}`,
          reportId,
          VALID_CATEGORIES.includes(pred.wasteCategory) ? pred.wasteCategory : wasteCategory,
          VALID_REPORT_TYPES.includes(pred.reportType) ? pred.reportType : reportType,
          pred.confidence === null || pred.confidence === undefined ? null : Number(pred.confidence),
          VALID_SEVERITIES.includes(pred.severity) ? pred.severity : severity,
          Number(pred.estimatedWeightKg) || estimatedWeightKg,
          Number(pred.recyclableFractionPct) || 0,
          cleanText(pred.environmentalConcerns, 350),
          cleanText(pred.recommendedAction, 350),
          JSON.stringify(Array.isArray(pred.ppeRequired) ? pred.ppeRequired : []),
          pred.isHazardous ? 1 : 0,
          cleanText(pred.summaryEn, 300),
          cleanText(pred.summarySn, 300),
          cleanText(pred.summaryNd, 300),
          cleanText(pred.modelUsed, 60) || 'gemini-4-hydrogen',
          pred.predictedAt || now,
        );
      }

      db.prepare(
        `INSERT INTO status_history (id, report_id, from_status, to_status, changed_by, role, note, timestamp)
         VALUES (?, ?, 'Submitted', 'Pending Review', ?, ?, ?, ?)`,
      ).run(
        `sh-${crypto.randomUUID()}`,
        reportId,
        req.authUser!.fullName,
        req.authUser!.role,
        'Report submitted and queued for administrator verification.',
        now,
      );

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    createNotification(
      null,
      'administrator',
      `New Waste Report: ${referenceCode}`,
      `${wasteCategory} (${priority} priority) reported in ${suburb}, ${city}.`,
      reportId,
    );
    createNotification(
      req.authUser!.id,
      null,
      `Report Received: ${referenceCode}`,
      `Your waste report in ${suburb} is now Pending Review.`,
      reportId,
    );

    writeAuditLog(
      req.authUser!.fullName,
      req.authUser!.role,
      'CREATE_WASTE_REPORT',
      'WasteReport',
      referenceCode,
      `Created ${wasteCategory} report (${priority}) in ${suburb}, ${city}.`,
    );

    return res.status(201).json({
      reportId,
      referenceCode,
      state: queryStateForUser(req.authUser!),
    });
    } catch (err: unknown) {
      console.error('Create waste report error:', err);
      return res.status(500).json({ error: 'Unable to save waste report. Please try again.' });
    }
  });

  app.post('/api/reports/:id/collection-request', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const reportRow = db
        .prepare('SELECT id, reference_code, resident_id, priority, suburb FROM waste_reports WHERE id = ?')
        .get(req.params.id) as
        | { id: string; reference_code: string; resident_id: string | null; priority: ReportPriority; suburb: string }
        | undefined;

      if (!reportRow) {
        return res.status(404).json({ error: 'Report not found.' });
      }
      if (req.authUser!.role === 'resident' && reportRow.resident_id !== req.authUser!.id) {
        return res.status(403).json({ error: 'You may only request collection for your own reports.' });
      }

      const windowText = cleanText(req.body?.requestedWindow, 80) || 'Next municipal morning shift';
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO collection_requests (id, report_id, requester_id, requested_window, priority, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'Requested', ?)`,
      ).run(`cr-${crypto.randomUUID()}`, reportRow.id, req.authUser!.id, windowText, reportRow.priority, now);

      createNotification(
        null,
        'administrator',
        `Collection Requested: ${reportRow.reference_code}`,
        `Resident requested pickup (${windowText}) for ${reportRow.suburb}.`,
        reportRow.id,
      );

      return res.status(201).json({ state: queryStateForUser(req.authUser!) });
    } catch (err: unknown) {
      console.error('Collection request error:', err);
      return res.status(500).json({ error: 'Unable to log collection request.' });
    }
  });

  app.patch('/api/reports/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const report = db
        .prepare('SELECT * FROM waste_reports WHERE id = ?')
        .get(req.params.id) as Record<string, unknown> | undefined;

    if (!report) {
      return res.status(404).json({ error: 'Waste report not found.' });
    }

    const body = req.body ?? {};
    const user = req.authUser!;
    const nextStatus = body.status as ReportStatus | undefined;

    if (user.role === 'resident') {
      return res.status(403).json({ error: 'Residents cannot directly change dispatch workflow statuses.' });
    }

    if (nextStatus && !VALID_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }

    if (user.role === 'collection_team' && nextStatus) {
      const allowedTeamStatuses: ReportStatus[] = ['In Progress', 'Collected'];
      if (!allowedTeamStatuses.includes(nextStatus)) {
        return res.status(403).json({
          error: 'Collection Teams can update tasks to In Progress or Collected.',
        });
      }
    }

    const now = new Date().toISOString();
    const prevStatus = String(report.status) as ReportStatus;
    const finalStatus = nextStatus ?? prevStatus;

    // Admin corrections (category, priority, team assignment, instructions, rejection reason)
    const updatedCategory =
      user.role === 'administrator' && VALID_CATEGORIES.includes(body.wasteCategory)
        ? body.wasteCategory
        : String(report.waste_category);
    const updatedPriority =
      user.role === 'administrator' && VALID_PRIORITIES.includes(body.priority)
        ? body.priority
        : String(report.priority);
    const updatedTeamId =
      user.role === 'administrator' && typeof body.assignedTeamUserId === 'string'
        ? body.assignedTeamUserId || null
        : (report.assigned_team_user_id as string | null);
    const updatedVehicleId =
      user.role === 'administrator' && typeof body.assignedVehicleId === 'string'
        ? body.assignedVehicleId || null
        : (report.assigned_vehicle_id as string | null);
    const updatedInstructions =
      user.role === 'administrator' && typeof body.collectionInstructions === 'string'
        ? cleanText(body.collectionInstructions, 300)
        : (report.collection_instructions as string | null);
    const rejectionReason =
      user.role === 'administrator' && finalStatus === 'Rejected'
        ? cleanText(body.rejectionReason, 250) || 'Report did not meet verification criteria.'
        : (report.rejection_reason as string | null);

    const evidenceNote =
      typeof body.collectionEvidenceNote === 'string' && body.collectionEvidenceNote.trim()
        ? cleanText(body.collectionEvidenceNote, 350)
        : (report.collection_evidence_note as string | null);
    const problemNote =
      typeof body.collectionProblemNote === 'string' && body.collectionProblemNote.trim()
        ? cleanText(body.collectionProblemNote, 350)
        : (report.collection_problem_note as string | null);

    db.prepare(
      `UPDATE waste_reports SET
        status = ?, waste_category = ?, priority = ?, assigned_team_user_id = ?, assigned_vehicle_id = ?,
        collection_instructions = ?, rejection_reason = ?, collection_evidence_note = ?, collection_problem_note = ?,
        updated_at = ?
       WHERE id = ?`,
    ).run(
      finalStatus,
      updatedCategory,
      updatedPriority,
      updatedTeamId,
      updatedVehicleId,
      updatedInstructions,
      rejectionReason,
      evidenceNote,
      problemNote,
      now,
      req.params.id,
    );

    // Optional before/after collection evidence photos
    if (Array.isArray(body.evidenceImages)) {
      for (const img of body.evidenceImages.slice(0, 4)) {
        const uri = typeof img?.storageUri === 'string' ? img.storageUri : '';
        if (!uri.startsWith('/api/uploads/')) continue;
        const stage =
          img.captureStage === 'before_collection' || img.captureStage === 'after_collection'
            ? img.captureStage
            : 'after_collection';
        db.prepare(
          `INSERT INTO report_images (
            id, report_id, storage_uri, capture_stage, mime_type, file_size_bytes,
            photo_lat, photo_lng, photo_captured_at, photo_location_source, uploaded_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, 'Collection Task Evidence', ?)`,
        ).run(
          `img-${crypto.randomUUID()}`,
          req.params.id,
          uri,
          stage,
          cleanText(img.mimeType, 40) || 'image/jpeg',
          Number(img.fileSizeBytes) || 0,
          now,
          now,
        );
      }
    }

    if (finalStatus === 'Collected' || finalStatus === 'Resolved') {
      db.prepare('UPDATE route_stops SET completed = 1 WHERE report_id = ?').run(req.params.id);
      const affectedPlans = db
        .prepare('SELECT DISTINCT route_plan_id FROM route_stops WHERE report_id = ?')
        .all(req.params.id) as { route_plan_id: string }[];
      for (const row of affectedPlans) {
        const openStops = db
          .prepare('SELECT COUNT(*) as cnt FROM route_stops WHERE route_plan_id = ? AND completed = 0')
          .get(row.route_plan_id) as { cnt: number };
        if (openStops.cnt === 0) {
          db.prepare("UPDATE route_plans SET status = 'Completed' WHERE id = ?").run(row.route_plan_id);
          const plan = db
            .prepare('SELECT vehicle_id FROM route_plans WHERE id = ?')
            .get(row.route_plan_id) as { vehicle_id: string } | undefined;
          if (plan) {
            db.prepare("UPDATE vehicles SET status = 'Available', current_load_kg = 0 WHERE id = ?").run(
              plan.vehicle_id,
            );
          }
        }
      }
    }

    const note =
      cleanText(body.note, 300) ||
      (problemNote ? `Issue reported: ${problemNote}` : `Status updated to ${finalStatus}.`);

    db.prepare(
      `INSERT INTO status_history (id, report_id, from_status, to_status, changed_by, role, note, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(`sh-${crypto.randomUUID()}`, req.params.id, prevStatus, finalStatus, user.fullName, user.role, note, now);

    if (report.resident_id) {
      createNotification(
        String(report.resident_id),
        null,
        `Report ${String(report.reference_code)} -> ${finalStatus}`,
        note,
        req.params.id,
      );
    }
    if (finalStatus === 'Assigned' && updatedTeamId) {
      createNotification(
        updatedTeamId,
        null,
        `New Task Assigned: ${String(report.reference_code)}`,
        `Collect ${updatedCategory} at ${String(report.confirmed_address)}.`,
        req.params.id,
      );
    }

    writeAuditLog(
      user.fullName,
      user.role,
      'UPDATE_REPORT_STATUS',
      'WasteReport',
      String(report.reference_code),
      `${prevStatus} -> ${finalStatus}: ${note}`,
    );

    return res.json({ state: queryStateForUser(user) });
    } catch (err: unknown) {
      console.error('Report status update error:', err);
      return res.status(500).json({ error: 'Unable to update report status.' });
    }
  });

  // Authorised GPS Ping during active Collection Team tasks only
  app.post(
    '/api/vehicles/gps-ping',
    requireAuth,
    requireRole('collection_team', 'administrator'),
    (req: AuthenticatedRequest, res) => {
      try {
        const latitude = Number(req.body?.latitude);
        const longitude = Number(req.body?.longitude);
        const accuracyM = Number.isFinite(Number(req.body?.accuracyM))
          ? Number(req.body.accuracyM)
          : null;
        const reportId = cleanText(req.body?.reportId, 80) || null;
        const requestedVehicleId =
          cleanText(req.body?.vehicleId, 80) || req.authUser!.assignedVehicleId || 'veh-001';

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
        }

        const existingVeh = db
          .prepare('SELECT id FROM vehicles WHERE id = ?')
          .get(requestedVehicleId) as { id: string } | undefined;
        const fallbackVeh = existingVeh
          ? existingVeh
          : (db.prepare('SELECT id FROM vehicles LIMIT 1').get() as { id: string } | undefined);
        if (!fallbackVeh) {
          return res.status(404).json({ error: 'No municipal vehicle record is available for GPS tracking.' });
        }

        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO gps_tracking (id, vehicle_id, team_user_id, report_id, latitude, longitude, accuracy_m, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(`gps-${crypto.randomUUID()}`, fallbackVeh.id, req.authUser!.id, reportId, latitude, longitude, accuracyM, now);

        db.prepare('UPDATE vehicles SET latitude = ?, longitude = ? WHERE id = ?').run(
          latitude,
          longitude,
          fallbackVeh.id,
        );

        return res.json({ ok: true, state: queryStateForUser(req.authUser!) });
      } catch (err: unknown) {
        console.error('GPS ping error:', err);
        return res.status(500).json({ error: 'Unable to record active-task GPS update.' });
      }
    },
  );

  app.patch(
    '/api/admin/users/:id/role',
    requireAuth,
    requireRole('administrator'),
    (req: AuthenticatedRequest, res) => {
      try {
        const targetId = req.params.id;
        const newRole = req.body?.role as UserRole;
        if (!['resident', 'collection_team', 'administrator'].includes(newRole)) {
          return res.status(400).json({ error: 'Invalid user role specified.' });
        }
        const target = db
          .prepare('SELECT id, full_name, email, role FROM users WHERE id = ?')
          .get(targetId) as { id: string; full_name: string; email: string; role: UserRole } | undefined;
        if (!target) {
          return res.status(404).json({ error: 'User not found.' });
        }
        if (target.id === req.authUser!.id && newRole !== 'administrator') {
          return res.status(400).json({ error: 'Administrators cannot demote their own active session.' });
        }
        db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(
          newRole,
          new Date().toISOString(),
          target.id,
        );
        writeAuditLog(
          req.authUser!.fullName,
          'administrator',
          'CHANGE_USER_ROLE',
          'User',
          target.id,
          `Changed role of ${target.email} from ${target.role} to ${newRole}.`,
        );
        return res.json({ state: queryStateForUser(req.authUser!) });
      } catch (err: unknown) {
        console.error('Change user role error:', err);
        return res.status(500).json({ error: 'Unable to update user role.' });
      }
    },
  );

  // Route Optimisation (Confirmed waste coordinates ONLY)
  app.post(
    '/api/routes/optimise',
    requireAuth,
    requireRole('administrator', 'collection_team'),
    (req: AuthenticatedRequest, res) => {
      try {
        const vehicleId = cleanText(req.body?.vehicleId, 60) || 'veh-001';
      const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId) as
        | Record<string, unknown>
        | undefined;
      if (!vehicle) {
        return res.status(404).json({ error: 'Selected collection vehicle not found.' });
      }

      const requestedIds = Array.isArray(req.body?.reportIds)
        ? req.body.reportIds.filter((x: unknown): x is string => typeof x === 'string')
        : [];

      const allReports = db
        .prepare("SELECT * FROM waste_reports WHERE status IN ('Pending Review', 'Verified', 'Assigned')")
        .all() as Record<string, unknown>[];

      const candidates = allReports.filter((r) => {
        if (requestedIds.length > 0) {
          return requestedIds.includes(String(r.id));
        }
        return String(r.status) === 'Verified' || String(r.status) === 'Pending Review';
      });

      if (candidates.length === 0) {
        return res.status(400).json({
          error: 'No verified or pending reports available for route optimisation.',
        });
      }

      const capacityKg = Number(vehicle.capacity_kg);
      const remaining = [...candidates];
      const stops: RouteStop[] = [];
      let currentLat = HARARE_DEPOT.latitude;
      let currentLng = HARARE_DEPOT.longitude;
      let totalDistanceKm = 0;
      let cumulativeMin = 0;
      let totalLoadKg = 0;

      while (remaining.length > 0) {
        let bestIdx = -1;
        let bestScore = Number.POSITIVE_INFINITY;
        let bestDist = 0;

        for (let i = 0; i < remaining.length; i++) {
          const cand = remaining[i];
          const weightKg = Number(cand.estimated_weight_kg);
          if (totalLoadKg + weightKg > capacityKg && stops.length > 0) continue;

          const dist = haversineKm(
            currentLat,
            currentLng,
            Number(cand.confirmed_lat),
            Number(cand.confirmed_lng),
          );
          const weightedScore =
            dist * priorityWeight(cand.priority as ReportPriority, cand.severity as ReportSeverity);
          if (weightedScore < bestScore) {
            bestScore = weightedScore;
            bestIdx = i;
            bestDist = dist;
          }
        }

        if (bestIdx === -1) break;
        const chosen = remaining.splice(bestIdx, 1)[0];
        const legDist = Math.max(0.4, bestDist);
        const travelMin = Math.round((legDist / 28) * 60) + 12;
        totalDistanceKm = Number((totalDistanceKm + legDist).toFixed(2));
        cumulativeMin += travelMin;
        totalLoadKg += Number(chosen.estimated_weight_kg);

        stops.push({
          sequence: stops.length + 1,
          reportId: String(chosen.id),
          referenceCode: String(chosen.reference_code),
          suburb: String(chosen.suburb),
          confirmedAddress: String(chosen.confirmed_address),
          wasteCategory: chosen.waste_category as WasteCategory,
          priority: chosen.priority as ReportPriority,
          severity: chosen.severity as ReportSeverity,
          estimatedWeightKg: Number(chosen.estimated_weight_kg),
          latitude: Number(chosen.confirmed_lat),
          longitude: Number(chosen.confirmed_lng),
          distanceFromPrevKm: legDist,
          etaMinutes: cumulativeMin,
          completed: false,
        });

        currentLat = Number(chosen.confirmed_lat);
        currentLng = Number(chosen.confirmed_lng);
      }

      if (stops.length === 0) {
        return res.status(400).json({ error: 'Selected reports exceed vehicle capacity.' });
      }

      const toDisposalKm = haversineKm(
        currentLat,
        currentLng,
        POMONA_DISPOSAL.latitude,
        POMONA_DISPOSAL.longitude,
      );
      totalDistanceKm = Number((totalDistanceKm + toDisposalKm).toFixed(2));
      const totalDurationMin = cumulativeMin + Math.round((toDisposalKm / 32) * 60) + 15;
      const estimatedFuelLitres = Number((totalDistanceKm * 0.35).toFixed(1));

      const now = new Date().toISOString();
      const planId = `rt-${crypto.randomUUID()}`;
      const existingPlans = db
        .prepare("SELECT plan_code FROM route_plans WHERE plan_code LIKE 'RP-2026-%'")
        .all() as { plan_code: string }[];
      let maxPlanSeq = 0;
      for (const row of existingPlans) {
        const n = Number.parseInt(row.plan_code.replace('RP-2026-', ''), 10);
        if (Number.isFinite(n) && n > maxPlanSeq) maxPlanSeq = n;
      }
      const planCode = `RP-2026-${String(maxPlanSeq + 1).padStart(3, '0')}`;

      db.exec('BEGIN;');
      try {
        db.prepare(
          `INSERT INTO route_plans (
            id, plan_code, vehicle_id, vehicle_call_sign, depot_name, depot_lat, depot_lng,
            disposal_site_name, disposal_lat, disposal_lng, total_distance_km, estimated_duration_min,
            estimated_fuel_litres, total_load_kg, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
        ).run(
          planId,
          planCode,
          vehicleId,
          String(vehicle.call_sign),
          HARARE_DEPOT.name,
          HARARE_DEPOT.latitude,
          HARARE_DEPOT.longitude,
          POMONA_DISPOSAL.name,
          POMONA_DISPOSAL.latitude,
          POMONA_DISPOSAL.longitude,
          totalDistanceKm,
          totalDurationMin,
          estimatedFuelLitres,
          totalLoadKg,
          now,
        );

        for (const s of stops) {
          db.prepare(
            `INSERT INTO route_stops (
              id, route_plan_id, report_id, sequence_no, suburb, confirmed_address, waste_category,
              priority, severity, estimated_weight_kg, latitude, longitude, distance_from_prev_km, eta_minutes, completed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          ).run(
            `stop-${crypto.randomUUID()}`,
            planId,
            s.reportId,
            s.sequence,
            s.suburb,
            s.confirmedAddress,
            s.wasteCategory,
            s.priority,
            s.severity,
            s.estimatedWeightKg,
            s.latitude,
            s.longitude,
            s.distanceFromPrevKm,
            s.etaMinutes,
          );

          db.prepare(
            "UPDATE waste_reports SET status = 'Assigned', assigned_vehicle_id = ?, route_plan_id = ?, updated_at = ? WHERE id = ?",
          ).run(vehicleId, planId, now, s.reportId);

          db.prepare(
            `INSERT INTO status_history (id, report_id, from_status, to_status, changed_by, role, note, timestamp)
             VALUES (?, ?, 'Verified', 'Assigned', ?, ?, ?, ?)`,
          ).run(
            `sh-${crypto.randomUUID()}`,
            s.reportId,
            req.authUser!.fullName,
            req.authUser!.role,
            `Stop #${s.sequence} assigned to ${String(vehicle.call_sign)} (${planCode}).`,
            now,
          );
        }

        db.prepare("UPDATE vehicles SET status = 'En Route', current_load_kg = ? WHERE id = ?").run(
          totalLoadKg,
          vehicleId,
        );
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      createNotification(
        null,
        'collection_team',
        `New Optimised Route: ${planCode}`,
        `${stops.length} stops (${totalDistanceKm} km) assigned to ${String(vehicle.call_sign)}.`,
        null,
      );

      writeAuditLog(
        req.authUser!.fullName,
        req.authUser!.role,
        'OPTIMISE_COLLECTION_ROUTE',
        'RoutePlan',
        planCode,
        `Generated ${stops.length}-stop route (${totalDistanceKm} km, ${totalLoadKg} kg) for ${String(vehicle.call_sign)}.`,
      );

      return res.status(201).json({ planCode, state: queryStateForUser(req.authUser!) });
      } catch (err: unknown) {
        console.error('Route optimisation error:', err);
        return res.status(500).json({ error: 'Unable to compute optimised route plan.' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Admin User Management & Notifications
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/users/collection-team',
    requireAuth,
    requireRole('administrator'),
    (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body ?? {};
        const fullName = cleanText(body.fullName, 80);
        const email = cleanText(body.email, 120).toLowerCase();
        const employeeId = cleanText(body.employeeId, 30).toUpperCase();
        const phone = cleanText(body.phone, 30) || null;
        const assignedVehicleId = cleanText(body.assignedVehicleId, 40) || null;
        const password = typeof body.password === 'string' ? body.password : '';

        if (!fullName || !employeeId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
          return res.status(400).json({
            error: 'Full name, employee ID, valid email, and an 8+ character password are required.',
          });
        }

        const dup = db
          .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(employee_id) = ?')
          .get(email, employeeId.toLowerCase());
        if (dup) {
          return res.status(409).json({ error: 'Email or Employee ID already exists.' });
        }

        const now = new Date().toISOString();
        const id = `usr-${crypto.randomUUID()}`;
        db.prepare(
          `INSERT INTO users (id, full_name, email, employee_id, phone, password_hash, role, city, assigned_vehicle_id, mfa_enabled, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'collection_team', 'Harare', ?, 0, 1, ?, ?)`,
        ).run(id, fullName, email, employeeId, phone, hashPassword(password), assignedVehicleId, now, now);

        writeAuditLog(
          req.authUser!.fullName,
          'administrator',
          'CREATE_COLLECTION_TEAM',
          'User',
          employeeId,
          `Provisioned collection team account for ${fullName} (${email}).`,
        );

        return res.status(201).json({ state: queryStateForUser(req.authUser!) });
      } catch (err: unknown) {
        console.error('Admin provision collection team error:', err);
        const isConflict = err instanceof Error && err.message.includes('UNIQUE');
        return res.status(isConflict ? 409 : 500).json({
          error: isConflict ? 'Email or Employee ID already exists.' : 'Could not create collection team account.',
        });
      }
    },
  );

  app.post(
    '/api/admin/users/:id/reset-code',
    requireAuth,
    requireRole('administrator'),
    (req: AuthenticatedRequest, res) => {
      try {
        const target = db
          .prepare('SELECT id, full_name, email FROM users WHERE id = ?')
          .get(req.params.id) as { id: string; full_name: string; email: string } | undefined;
        if (!target) {
          return res.status(404).json({ error: 'User not found.' });
        }
        const resetCode = crypto.randomBytes(4).toString('hex').toUpperCase();
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO password_resets (id, user_id, token_hash, expires_at, used_at, issued_by, created_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?)`,
        ).run(`rst-${crypto.randomUUID()}`, target.id, hashToken(resetCode), expiresAt, req.authUser!.id, new Date().toISOString());

        writeAuditLog(
          req.authUser!.fullName,
          'administrator',
          'ISSUE_RESET_CODE',
          'User',
          target.id,
          `Issued 15-minute password reset code for ${target.email}.`,
        );
        return res.json({ resetCode, expiresAt, email: target.email });
      } catch (err: unknown) {
        console.error('Issue reset code error:', err);
        return res.status(500).json({ error: 'Unable to issue password reset code.' });
      }
    },
  );

  app.patch(
    '/api/admin/users/:id/toggle-active',
    requireAuth,
    requireRole('administrator'),
    (req: AuthenticatedRequest, res) => {
      try {
        if (req.params.id === req.authUser!.id) {
          return res.status(400).json({ error: 'You cannot deactivate your own active administrator session.' });
        }
        const target = db
          .prepare('SELECT id, is_active, email FROM users WHERE id = ?')
          .get(req.params.id) as { id: string; is_active: number; email: string } | undefined;
        if (!target) {
          return res.status(404).json({ error: 'User not found.' });
        }
        const nextActive = target.is_active ? 0 : 1;
        db.prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?').run(
          nextActive,
          new Date().toISOString(),
          target.id,
        );
        if (!nextActive) {
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
        }
        writeAuditLog(
          req.authUser!.fullName,
          'administrator',
          nextActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
          'User',
          target.id,
          `${nextActive ? 'Activated' : 'Deactivated'} user ${target.email}.`,
        );
        return res.json({ state: queryStateForUser(req.authUser!) });
      } catch (err: unknown) {
        console.error('Toggle active user error:', err);
        return res.status(500).json({ error: 'Unable to update user status.' });
      }
    },
  );

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      db.prepare(
        `UPDATE notifications SET is_read = 1
         WHERE id = ? AND (recipient_user_id = ? OR recipient_role = ? OR (recipient_user_id IS NULL AND recipient_role IS NULL))`,
      ).run(req.params.id, req.authUser!.id, req.authUser!.role);
      return res.json({ state: queryStateForUser(req.authUser!) });
    } catch (err: unknown) {
      console.error('Mark notification read error:', err);
      return res.status(500).json({ error: 'Unable to update notification.' });
    }
  });

  // ---------------------------------------------------------------------------
  // AI Waste Identification (Gemini Multimodal Vision) & Master Brain Assistant
  // ---------------------------------------------------------------------------
  app.post('/api/ai/classify-waste', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error:
            'AI classification is temporarily unavailable (GEMINI_API_KEY not configured). Please select the waste category manually and continue your report.',
        });
      }

      const body = req.body ?? {};
      const contextNote = cleanText(body.note, 400);
      const locationName = cleanText(body.locationName, 100) || 'Zimbabwe';

      let base64Data = '';
      let mimeType = 'image/jpeg';

      if (typeof body.imageDataUrl === 'string' && body.imageDataUrl.startsWith('data:image/')) {
        const match = body.imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) {
          return res.status(400).json({ error: 'Invalid image payload.' });
        }
        mimeType = match[1];
        base64Data = match[2];
      } else if (
        typeof body.storageUri === 'string' &&
        body.storageUri.startsWith('/api/uploads/')
      ) {
        const safeName = path.basename(body.storageUri);
        const absPath = path.resolve(UPLOADS_DIR, safeName);
        if (!absPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(absPath)) {
          return res.status(404).json({ error: 'Uploaded photograph not found.' });
        }
        base64Data = fs.readFileSync(absPath).toString('base64');
        mimeType = safeName.endsWith('.png')
          ? 'image/png'
          : safeName.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
      } else {
        return res.status(400).json({ error: 'Please capture or upload a photograph first.' });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            {
              text: `Analyse this waste photograph from ${locationName}. ${
                contextNote ? `Reporter note: "${contextNote}".` : ''
              } Classify into one exact wasteCategory from [Plastic, Paper, Cardboard, Glass, Metal, Organic waste, Electronic waste, Hazardous waste, General waste, Mixed waste], and one exact reportType from [Illegal dumping, Overflowing bins, Uncollected household waste, Roadside waste, Electronic waste, Environmental pollution, Other waste-related problems]. Provide a confidence integer (0-100) only reflecting visual certainty, severity [Low, Medium, High, Critical], estimatedWeightKg, recyclableFractionPct, environmentalConcerns, recommendedAction, ppeRequired array, isHazardous boolean (true if chemical, medical, sharp biohazard, asbestos, or toxic e-waste), and concise 1-sentence community summaries in English, ChiShona (summarySn), and isiNdebele (summaryNd). Use British English.`,
            },
          ],
        },
        config: {
          systemInstruction:
            'You are PixelDebris Vision AI operating in Zimbabwe. Be factual, safety-first, and honest. Never exaggerate certainty.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              wasteCategory: { type: Type.STRING },
              reportType: { type: Type.STRING },
              confidence: { type: Type.INTEGER },
              severity: { type: Type.STRING },
              estimatedWeightKg: { type: Type.NUMBER },
              recyclableFractionPct: { type: Type.INTEGER },
              environmentalConcerns: { type: Type.STRING },
              recommendedAction: { type: Type.STRING },
              ppeRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
              isHazardous: { type: Type.BOOLEAN },
              summaryEn: { type: Type.STRING },
              summarySn: { type: Type.STRING },
              summaryNd: { type: Type.STRING },
            },
            required: [
              'wasteCategory',
              'reportType',
              'confidence',
              'severity',
              'estimatedWeightKg',
              'recyclableFractionPct',
              'environmentalConcerns',
              'recommendedAction',
              'ppeRequired',
              'isHazardous',
              'summaryEn',
              'summarySn',
              'summaryNd',
            ],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as Partial<AiPrediction>;
      const cat: WasteCategory = VALID_CATEGORIES.includes(parsed.wasteCategory as WasteCategory)
        ? (parsed.wasteCategory as WasteCategory)
        : 'Mixed waste';
      const isHazard = Boolean(parsed.isHazardous) || cat === 'Hazardous waste';

      const prediction: AiPrediction = {
        wasteCategory: cat,
        reportType: VALID_REPORT_TYPES.includes(parsed.reportType as ReportType)
          ? (parsed.reportType as ReportType)
          : 'Illegal dumping',
        confidence:
          typeof parsed.confidence === 'number' && parsed.confidence > 0
            ? Math.min(100, Math.round(parsed.confidence))
            : null,
        severity: VALID_SEVERITIES.includes(parsed.severity as ReportSeverity)
          ? (parsed.severity as ReportSeverity)
          : 'Medium',
        estimatedWeightKg: Math.max(5, Math.round(Number(parsed.estimatedWeightKg) || 100)),
        recyclableFractionPct: Math.max(
          0,
          Math.min(100, Math.round(Number(parsed.recyclableFractionPct) || 35)),
        ),
        environmentalConcerns:
          cleanText(parsed.environmentalConcerns, 320) ||
          'Potential stormwater obstruction and local environmental contamination.',
        recommendedAction: isHazard
          ? 'Do not touch or approach this waste. Keep clear of the site and submit this report so authorised municipal/EMA teams can handle containment.'
          : cleanText(parsed.recommendedAction, 320) || 'Schedule municipal collection.',
        ppeRequired: Array.isArray(parsed.ppeRequired)
          ? parsed.ppeRequired.slice(0, 5).map((p) => cleanText(p, 50))
          : ['Heavy-duty gloves', 'Safety boots'],
        isHazardous: isHazard,
        summaryEn: cleanText(parsed.summaryEn, 260),
        summarySn: cleanText(parsed.summarySn, 260),
        summaryNd: cleanText(parsed.summaryNd, 260),
        modelUsed: 'gemini-4-hydrogen',
        predictedAt: new Date().toISOString(),
      };

      return res.json({ prediction });
    } catch (err: unknown) {
      console.error('Gemini waste classification error:', err);
      const message = err instanceof Error ? err.message : 'AI service unavailable.';
      return res.status(502).json({
        error: `AI waste classification failed (${message}). You may select the waste category manually and continue.`,
      });
    }
  });

  app.post('/api/ai/assistant', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Please check the Settings > Secrets panel.',
        });
      }

      const body = req.body ?? {};
      const prompt = cleanText(body.prompt, 4000);
      const mode = cleanText(body.mode, 60) || 'technical';
      const language = cleanText(body.language, 10) || 'en';
      if (!prompt) {
        return res.status(400).json({ error: 'Prompt is required.' });
      }

      const reportCounts = db
        .prepare('SELECT COUNT(*) as total FROM waste_reports')
        .get() as { total: number };
      const vehicleCounts = db
        .prepare('SELECT COUNT(*) as total FROM vehicles')
        .get() as { total: number };

      const systemInstruction = `You are PixelDebris AI, the dedicated technical knowledge centre for the PixelDebris Zimbabwe Smart Waste Management System ("Cleaner Communities. Smarter Waste Management.").
Rules:
- Use British English throughout.
- Use Harvard referencing conventions for Academic Chapters 1–6, never fabricating citations, test metrics, or partnerships.
- Distinguish clearly between Implemented, Defined, Proposed, Tested, Pending, and Requires Verification.
- Current database state: ${reportCounts.total} waste reports, ${vehicleCounts.total} municipal vehicles, authenticated user role: ${req.authUser!.role}.
- Active mode: ${mode}. Language preference: ${language}.`;

      const rawHistory: unknown[] = Array.isArray(body.history) ? body.history.slice(-8) : [];
      const filteredHistory = rawHistory.filter(
        (m): m is { role: 'user' | 'model'; text: string } =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as { role?: string }).role === 'user' ||
            (m as { role?: string }).role === 'model') &&
          typeof (m as { text?: string }).text === 'string',
      );
      const conversationContents = [
        ...filteredHistory.map((m) => ({
          role: m.role,
          parts: [{ text: cleanText(m.text, 3000) }],
        })),
        { role: 'user' as const, parts: [{ text: prompt }] },
      ];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: conversationContents,
        config: { systemInstruction },
      });

      const reply = response.text?.trim();
      if (!reply) {
        return res.status(502).json({ error: 'Empty response from Gemini AI.' });
      }
      return res.json({ reply, modelUsed: 'gemini-4-hydrogen' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Assistant request failed.';
      return res.status(500).json({ error: message });
    }
  });

  // Ensure unmatched /api requests and Express API errors always return JSON (never HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (req.path.startsWith('/api')) {
        console.error('API middleware error:', err);
        const status =
          typeof (err as { status?: unknown })?.status === 'number'
            ? (err as { status: number }).status
            : 500;
        const message =
          err instanceof SyntaxError
            ? 'Invalid JSON request body.'
            : err instanceof Error
              ? err.message
              : 'Internal server error.';
        if (!res.headersSent) {
          res.status(status).json({ error: message });
        }
        return;
      }
      next(err);
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        cors: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PixelDebris server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PixelDebris server:', err);
  process.exit(1);
});
