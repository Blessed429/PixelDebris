import type { LanguageCode, UserRole, WasteCategory } from '../types/pixeldebris';

export interface SuburbPreset {
  city: string;
  suburb: string;
  ward: string;
  latitude: number;
  longitude: number;
}

export const ZIMBABWE_CITIES = [
  'Harare',
  'Bulawayo',
  'Gweru',
  'Mutare',
  'Masvingo',
  'Kwekwe',
  'Victoria Falls',
] as const;

export const ZIMBABWE_SUBURB_PRESETS: SuburbPreset[] = [
  { city: 'Harare', suburb: 'Harare CBD (Copacabana)', ward: 'Ward 6', latitude: -17.8321, longitude: 31.0419 },
  { city: 'Harare', suburb: 'Mbare', ward: 'Ward 4', latitude: -17.8578, longitude: 31.0365 },
  { city: 'Harare', suburb: 'Avondale', ward: 'Ward 7', latitude: -17.8018, longitude: 31.0362 },
  { city: 'Harare', suburb: 'Highfield (Machipisa)', ward: 'Ward 25', latitude: -17.8891, longitude: 30.9964 },
  { city: 'Harare', suburb: 'Workington Industrial', ward: 'Ward 11', latitude: -17.8489, longitude: 31.0185 },
  { city: 'Harare', suburb: 'Borrowdale', ward: 'Ward 18', latitude: -17.7568, longitude: 31.0879 },
  { city: 'Harare', suburb: 'Glen View 3', ward: 'Ward 31', latitude: -17.9042, longitude: 30.9461 },
  { city: 'Bulawayo', suburb: 'Bulawayo CBD', ward: 'Ward 1', latitude: -20.1569, longitude: 28.5833 },
  { city: 'Bulawayo', suburb: 'Nkulumane', ward: 'Ward 20', latitude: -20.1912, longitude: 28.5284 },
  { city: 'Gweru', suburb: 'Mkoba', ward: 'Ward 12', latitude: -19.4572, longitude: 29.7689 },
  { city: 'Mutare', suburb: 'Sakubva', ward: 'Ward 2', latitude: -18.9858, longitude: 32.6542 },
  { city: 'Masvingo', suburb: 'Mucheke', ward: 'Ward 4', latitude: -20.0744, longitude: 30.8286 },
  { city: 'Kwekwe', suburb: 'Mbizo', ward: 'Ward 8', latitude: -18.9281, longitude: 29.8149 },
  { city: 'Victoria Falls', suburb: 'Chinotimba', ward: 'Ward 5', latitude: -17.9329, longitude: 25.8307 },
];

export const STANDARD_WASTE_CATEGORIES: WasteCategory[] = [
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

export const SAMPLE_FIELD_PHOTOS = [
  {
    id: 'sample-plastic',
    label: 'Mbare Roadside Plastic Dump',
    imageUrl: '/src/assets/images/waste_plastic_bottles_dump_1796330402240.jpg',
    defaultSuburb: 'Mbare',
    defaultNote: 'Plastic PET bottles and bags accumulating beside concrete stormwater drain.',
  },
  {
    id: 'sample-bin',
    label: 'CBD Overflowing Skip Bin',
    imageUrl: '/src/assets/images/waste_overflowing_municipal_bin_1796330403255.jpg',
    defaultSuburb: 'Harare CBD (Copacabana)',
    defaultNote: 'Municipal green skip container overflowing onto sidewalk.',
  },
  {
    id: 'sample-ewaste',
    label: 'Workington E-Waste Stockpile',
    imageUrl: '/src/assets/images/waste_ewaste_scrap_pile_1796330402437.jpg',
    defaultSuburb: 'Workington Industrial',
    defaultNote: 'Discarded CRT displays, circuit boards, and stripped copper cables.',
  },
];

export function formatHarareTime(isoString: string | null | undefined): string {
  if (!isoString) return 'Unavailable';
  try {
    return new Intl.DateTimeFormat('en-ZW', {
      timeZone: 'Africa/Harare',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export const UI_COPY: Record<
  LanguageCode,
  {
    tagline: string;
    reportWasteBtn: string;
    roleLabels: Record<UserRole, string>;
  }
> = {
  en: {
    tagline: 'Cleaner Communities. Smarter Waste Management.',
    reportWasteBtn: 'Report Waste',
    roleLabels: {
      resident: 'Resident',
      collection_team: 'Collection Team',
      administrator: 'Administrator',
    },
  },
  sn: {
    tagline: 'Nharaunda Dzakachena. Kuchengetedza Marara Zvine Hungwaru.',
    reportWasteBtn: 'Mhan’ara Marara',
    roleLabels: {
      resident: 'Mugari',
      collection_team: 'Chikwata cheKutakura',
      administrator: 'Murongi Mukuru',
    },
  },
  nd: {
    tagline: 'Imiphakathi Ehlanzekileyo. Ukuphathwa Kwezibi Ngokuhlakanipha.',
    reportWasteBtn: 'Bika Izibi',
    roleLabels: {
      resident: 'Umhlali',
      collection_team: 'Iqembu Lokuthutha',
      administrator: 'Umphathi',
    },
  },
};

export interface DatabaseEntitySpec {
  name: string;
  purpose: string;
  primaryKey: string;
  keyFields: string[];
  relationships: string;
}

export const DATABASE_ENTITIES: DatabaseEntitySpec[] = [
  {
    name: 'Users',
    purpose: 'Residents, collection team crews, and administrators with hashed scrypt credentials and optional MFA.',
    primaryKey: 'id',
    keyFields: ['full_name', 'email', 'employee_id', 'phone', 'password_hash', 'role', 'mfa_enabled'],
    relationships: '1:N -> Sessions, Waste Reports, Collection Requests, Audit Logs',
  },
  {
    name: 'Waste Categories',
    purpose: 'Standard 10 waste classifications (Plastic through Mixed waste) and safety protocols.',
    primaryKey: 'id',
    keyFields: ['name', 'hazard_level', 'recyclable_flag', 'handling_protocol'],
    relationships: '1:N -> Waste Reports, AI Predictions',
  },
  {
    name: 'Waste Reports',
    purpose: 'Core incident record storing nullable photo GPS, private submission GPS, and confirmed waste GPS.',
    primaryKey: 'id',
    keyFields: ['reference_code', 'priority', 'status', 'photo_lat/lng', 'submission_lat/lng', 'confirmed_lat/lng'],
    relationships: 'N:1 -> Users; 1:N -> Report Images, Status History; 1:1 -> AI Predictions',
  },
  {
    name: 'Report Images',
    purpose: 'Individual photograph metadata per report including before/after collection evidence stages.',
    primaryKey: 'id',
    keyFields: ['report_id', 'storage_uri', 'capture_stage', 'photo_lat', 'photo_lng', 'photo_location_source'],
    relationships: 'N:1 -> Waste Reports',
  },
  {
    name: 'AI Predictions',
    purpose: 'Multimodal Gemini waste classification outputs, environmental concerns, and hazard flags.',
    primaryKey: 'id',
    keyFields: ['report_id', 'waste_category', 'confidence', 'is_hazardous', 'recommended_action'],
    relationships: '1:1 -> Waste Reports',
  },
  {
    name: 'Collection Requests',
    purpose: 'Resident pickup requests tied to verified waste reports.',
    primaryKey: 'id',
    keyFields: ['report_id', 'requester_id', 'requested_window', 'priority', 'status'],
    relationships: 'N:1 -> Waste Reports, Users',
  },
  {
    name: 'Vehicles',
    purpose: 'Municipal compactors, skip loaders, and e-waste vans.',
    primaryKey: 'id',
    keyFields: ['registration', 'call_sign', 'type', 'capacity_kg', 'status', 'latitude', 'longitude'],
    relationships: '1:N -> Route Plans, GPS Tracking',
  },
  {
    name: 'Route Plans',
    purpose: 'Optimised multi-stop collection plans using confirmed waste coordinates.',
    primaryKey: 'id',
    keyFields: ['plan_code', 'vehicle_id', 'total_distance_km', 'estimated_fuel_litres', 'total_load_kg'],
    relationships: 'N:1 -> Vehicles; 1:N -> Route Stops',
  },
  {
    name: 'Route Stops',
    purpose: 'Ordered collection waypoints with leg distance and completion tracking.',
    primaryKey: 'id',
    keyFields: ['route_plan_id', 'report_id', 'sequence_no', 'confirmed_address', 'completed'],
    relationships: 'N:1 -> Route Plans, Waste Reports',
  },
  {
    name: 'GPS Tracking',
    purpose: 'Authorised vehicle GPS updates logged strictly during active collection tasks.',
    primaryKey: 'id',
    keyFields: ['vehicle_id', 'team_user_id', 'report_id', 'latitude', 'longitude', 'recorded_at'],
    relationships: 'N:1 -> Vehicles, Users',
  },
  {
    name: 'Recycling Points',
    purpose: 'Community buy-back centres and material recovery cooperatives across Zimbabwe.',
    primaryKey: 'id',
    keyFields: ['name', 'city', 'suburb', 'accepted_categories_json', 'operating_hours'],
    relationships: 'Spatial reference layer',
  },
  {
    name: 'Status History',
    purpose: 'Immutable lifecycle audit trail for every report state transition.',
    primaryKey: 'id',
    keyFields: ['report_id', 'from_status', 'to_status', 'changed_by', 'note', 'timestamp'],
    relationships: 'N:1 -> Waste Reports',
  },
  {
    name: 'Notifications',
    purpose: 'Targeted alerts for residents, collection crews, and administrators.',
    primaryKey: 'id',
    keyFields: ['recipient_user_id', 'recipient_role', 'title', 'message', 'is_read'],
    relationships: 'N:1 -> Users, Waste Reports',
  },
  {
    name: 'Sessions & Password Resets',
    purpose: 'Hashed session tokens with expiration and 15-minute password reset tokens.',
    primaryKey: 'id',
    keyFields: ['user_id', 'token_hash', 'expires_at', 'remember_me'],
    relationships: 'N:1 -> Users',
  },
  {
    name: 'Audit Logs',
    purpose: 'Governance log recording authentication, verification, dispatch, and security actions.',
    primaryKey: 'id',
    keyFields: ['actor', 'role', 'action', 'entity_type', 'entity_id', 'timestamp'],
    relationships: 'System-wide governance',
  },
];
