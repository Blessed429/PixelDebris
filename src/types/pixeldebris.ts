export type LanguageCode = 'en' | 'sn' | 'nd';

export type UserRole = 'resident' | 'collection_team' | 'administrator';

export type WasteCategory =
  | 'Plastic'
  | 'Paper'
  | 'Cardboard'
  | 'Glass'
  | 'Metal'
  | 'Organic waste'
  | 'Electronic waste'
  | 'Hazardous waste'
  | 'General waste'
  | 'Mixed waste';

export type ReportType =
  | 'Illegal dumping'
  | 'Overflowing bins'
  | 'Uncollected household waste'
  | 'Roadside waste'
  | 'Electronic waste'
  | 'Environmental pollution'
  | 'Other waste-related problems';

export type ReportSeverity = 'Low' | 'Medium' | 'High' | 'Critical';

export type ReportPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export type ReportStatus =
  | 'Submitted'
  | 'Pending Review'
  | 'Verified'
  | 'Assigned'
  | 'In Progress'
  | 'Collected'
  | 'Resolved'
  | 'Rejected';

export type ProjectProgressStatus =
  | 'Defined'
  | 'Proposed'
  | 'In Progress'
  | 'Implemented'
  | 'Tested'
  | 'Pending'
  | 'Requires Verification';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  employeeId?: string | null;
  phone?: string | null;
  role: UserRole;
  ward?: string | null;
  city?: string | null;
  assignedVehicleId?: string | null;
  mfaEnabled: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface ReportImageRecord {
  id: string;
  reportId: string;
  storageUri: string;
  captureStage: 'initial' | 'before_collection' | 'after_collection';
  mimeType: string;
  fileSizeBytes: number;
  photoLat: number | null;
  photoLng: number | null;
  photoCapturedAt: string | null;
  photoLocationSource: string;
  uploadedAt: string;
}

export interface AiPrediction {
  wasteCategory: WasteCategory;
  reportType: ReportType;
  confidence: number | null;
  severity: ReportSeverity;
  estimatedWeightKg: number;
  recyclableFractionPct: number;
  environmentalConcerns: string;
  recommendedAction: string;
  ppeRequired: string[];
  isHazardous: boolean;
  summaryEn: string;
  summarySn: string;
  summaryNd: string;
  modelUsed: string;
  predictedAt: string;
}

export interface StatusHistoryEntry {
  id: string;
  reportId: string;
  fromStatus: ReportStatus | null;
  toStatus: ReportStatus;
  changedBy: string;
  role: UserRole;
  note: string;
  timestamp: string;
}

export interface WasteReport {
  id: string;
  referenceCode: string;
  residentId: string | null;
  reportedBy: string;
  title: string;
  description: string;
  reportType: ReportType;
  wasteCategory: WasteCategory;
  quantityEstimate: string;
  estimatedWeightKg: number;
  severity: ReportSeverity;
  priority: ReportPriority;
  status: ReportStatus;
  rejectionReason?: string | null;
  city: string;
  suburb: string;
  ward: string;
  landmarks?: string | null;
  comments?: string | null;
  // 3 distinct location tiers
  photoLat: number | null;
  photoLng: number | null;
  photoCapturedAt: string | null;
  photoLocationSource: string | null;
  submissionLat?: number | null;
  submissionLng?: number | null;
  submissionAccuracyM?: number | null;
  confirmedLat: number;
  confirmedLng: number;
  confirmedAddress: string;
  locationConfirmedAt: string;
  // Relations & evidence
  imageUrl: string;
  images: ReportImageRecord[];
  assignedVehicleId: string | null;
  assignedTeamUserId: string | null;
  assignedTeamName?: string | null;
  routePlanId: string | null;
  collectionInstructions?: string | null;
  collectionEvidenceNote?: string | null;
  collectionProblemNote?: string | null;
  aiPrediction: AiPrediction | null;
  createdAt: string;
  updatedAt: string;
}

export interface Vehicle {
  id: string;
  registration: string;
  callSign: string;
  type: 'Compactor Truck' | 'Skip Loader' | 'E-Waste Van' | 'Tipper Truck';
  capacityKg: number;
  currentLoadKg: number;
  driverName: string;
  crewSize: number;
  status: 'Available' | 'En Route' | 'Loading' | 'Maintenance';
  depotName: string;
  latitude: number;
  longitude: number;
}

export interface RouteStop {
  sequence: number;
  reportId: string;
  referenceCode: string;
  suburb: string;
  confirmedAddress: string;
  wasteCategory: WasteCategory;
  priority: ReportPriority;
  severity: ReportSeverity;
  estimatedWeightKg: number;
  latitude: number;
  longitude: number;
  distanceFromPrevKm: number;
  etaMinutes: number;
  completed: boolean;
}

export interface RoutePlan {
  id: string;
  planCode: string;
  vehicleId: string;
  vehicleCallSign: string;
  depotName: string;
  depotLat: number;
  depotLng: number;
  disposalSiteName: string;
  disposalLat: number;
  disposalLng: number;
  totalDistanceKm: number;
  estimatedDurationMin: number;
  estimatedFuelLitres: number;
  totalLoadKg: number;
  stops: RouteStop[];
  status: 'Planned' | 'Active' | 'Completed';
  createdAt: string;
}

export interface CollectionRequest {
  id: string;
  reportId: string;
  requesterId: string;
  requestedWindow: string;
  priority: ReportPriority;
  status: 'Requested' | 'Scheduled' | 'Completed';
  createdAt: string;
}

export interface RecyclingPoint {
  id: string;
  name: string;
  city: string;
  suburb: string;
  acceptedCategories: WasteCategory[];
  operatingHours: string;
  latitude: number;
  longitude: number;
}

export interface NotificationEntry {
  id: string;
  recipientUserId: string | null;
  recipientRole: UserRole | null;
  title: string;
  message: string;
  relatedReportId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  role: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  detail: string;
  timestamp: string;
}

export interface ProgressRegisterItem {
  id: string;
  module: string;
  capability: string;
  status: ProjectProgressStatus;
  stackAlignment: string;
  notes: string;
}

export interface FeedbackEntry {
  id: string;
  reportId: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface PixelDebrisState {
  reports: WasteReport[];
  vehicles: Vehicle[];
  routePlans: RoutePlan[];
  recyclingPoints: RecyclingPoint[];
  collectionRequests: CollectionRequest[];
  statusHistory: StatusHistoryEntry[];
  notifications: NotificationEntry[];
  auditLogs: AuditLogEntry[];
  feedback: FeedbackEntry[];
  progressRegister: ProgressRegisterItem[];
  users?: AuthUser[];
}
