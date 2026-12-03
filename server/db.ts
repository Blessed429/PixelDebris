import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.resolve(ROOT_DIR, '.data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'pixeldebris.sqlite');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');

interface Migration {
  id: string;
  description: string;
  up: () => void;
}

const migrations: Migration[] = [
  {
    id: '001_initial_schema',
    description: 'Create core relational tables for PixelDebris auth, waste reporting, GPS, fleet, and audit logging',
    up: () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          employee_id TEXT UNIQUE,
          phone TEXT,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('resident', 'collection_team', 'administrator')),
          ward TEXT,
          city TEXT DEFAULT 'Harare',
          assigned_vehicle_id TEXT,
          mfa_enabled INTEGER NOT NULL DEFAULT 0,
          mfa_secret TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
        CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          remember_me INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

        CREATE TABLE IF NOT EXISTS password_resets (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          issued_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS waste_categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          hazard_level TEXT NOT NULL,
          recyclable_flag INTEGER NOT NULL DEFAULT 1,
          handling_protocol TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS vehicles (
          id TEXT PRIMARY KEY,
          registration TEXT NOT NULL UNIQUE,
          call_sign TEXT NOT NULL UNIQUE,
          type TEXT NOT NULL,
          capacity_kg INTEGER NOT NULL,
          current_load_kg INTEGER NOT NULL DEFAULT 0,
          driver_name TEXT NOT NULL,
          crew_size INTEGER NOT NULL DEFAULT 3,
          status TEXT NOT NULL,
          depot_name TEXT NOT NULL,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS route_plans (
          id TEXT PRIMARY KEY,
          plan_code TEXT NOT NULL UNIQUE,
          vehicle_id TEXT NOT NULL,
          vehicle_call_sign TEXT NOT NULL,
          depot_name TEXT NOT NULL,
          depot_lat REAL NOT NULL,
          depot_lng REAL NOT NULL,
          disposal_site_name TEXT NOT NULL,
          disposal_lat REAL NOT NULL,
          disposal_lng REAL NOT NULL,
          total_distance_km REAL NOT NULL,
          estimated_duration_min INTEGER NOT NULL,
          estimated_fuel_litres REAL NOT NULL,
          total_load_kg INTEGER NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (vehicle_id) REFERENCES vehicles(id)
        );

        CREATE TABLE IF NOT EXISTS waste_reports (
          id TEXT PRIMARY KEY,
          reference_code TEXT NOT NULL UNIQUE,
          resident_id TEXT,
          reported_by TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          report_type TEXT NOT NULL,
          waste_category TEXT NOT NULL,
          quantity_estimate TEXT NOT NULL DEFAULT 'Medium load',
          estimated_weight_kg REAL NOT NULL,
          severity TEXT NOT NULL,
          priority TEXT NOT NULL DEFAULT 'Medium',
          status TEXT NOT NULL,
          rejection_reason TEXT,
          city TEXT NOT NULL,
          suburb TEXT NOT NULL,
          ward TEXT NOT NULL,
          landmarks TEXT,
          comments TEXT,
          photo_lat REAL,
          photo_lng REAL,
          photo_captured_at TEXT,
          photo_location_source TEXT,
          submission_lat REAL,
          submission_lng REAL,
          submission_accuracy_m REAL,
          confirmed_lat REAL NOT NULL,
          confirmed_lng REAL NOT NULL,
          confirmed_address TEXT NOT NULL,
          location_confirmed_at TEXT NOT NULL,
          image_url TEXT NOT NULL,
          assigned_vehicle_id TEXT,
          assigned_team_user_id TEXT,
          route_plan_id TEXT,
          collection_instructions TEXT,
          collection_evidence_note TEXT,
          collection_problem_note TEXT,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (resident_id) REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (assigned_vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL,
          FOREIGN KEY (assigned_team_user_id) REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (route_plan_id) REFERENCES route_plans(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reports_status ON waste_reports(status);
        CREATE INDEX IF NOT EXISTS idx_reports_resident ON waste_reports(resident_id);
        CREATE INDEX IF NOT EXISTS idx_reports_coords ON waste_reports(confirmed_lat, confirmed_lng);

        CREATE TABLE IF NOT EXISTS report_images (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          storage_uri TEXT NOT NULL,
          capture_stage TEXT NOT NULL DEFAULT 'initial',
          mime_type TEXT NOT NULL,
          file_size_bytes INTEGER NOT NULL DEFAULT 0,
          photo_lat REAL,
          photo_lng REAL,
          photo_captured_at TEXT,
          photo_location_source TEXT NOT NULL,
          uploaded_at TEXT NOT NULL,
          FOREIGN KEY (report_id) REFERENCES waste_reports(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_report_images_report_id ON report_images(report_id);

        CREATE TABLE IF NOT EXISTS ai_predictions (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL UNIQUE,
          waste_category TEXT NOT NULL,
          report_type TEXT NOT NULL,
          confidence REAL,
          severity TEXT NOT NULL,
          estimated_weight_kg REAL NOT NULL,
          recyclable_fraction_pct INTEGER NOT NULL,
          environmental_concerns TEXT NOT NULL DEFAULT '',
          recommended_action TEXT NOT NULL,
          ppe_required_json TEXT NOT NULL,
          is_hazardous INTEGER NOT NULL DEFAULT 0,
          summary_en TEXT NOT NULL,
          summary_sn TEXT NOT NULL,
          summary_nd TEXT NOT NULL,
          model_used TEXT NOT NULL,
          predicted_at TEXT NOT NULL,
          FOREIGN KEY (report_id) REFERENCES waste_reports(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS route_stops (
          id TEXT PRIMARY KEY,
          route_plan_id TEXT NOT NULL,
          report_id TEXT NOT NULL,
          sequence_no INTEGER NOT NULL,
          suburb TEXT NOT NULL,
          confirmed_address TEXT NOT NULL,
          waste_category TEXT NOT NULL,
          priority TEXT NOT NULL,
          severity TEXT NOT NULL,
          estimated_weight_kg REAL NOT NULL,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL,
          distance_from_prev_km REAL NOT NULL,
          eta_minutes INTEGER NOT NULL,
          completed INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (route_plan_id) REFERENCES route_plans(id) ON DELETE CASCADE,
          FOREIGN KEY (report_id) REFERENCES waste_reports(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS collection_requests (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          requester_id TEXT NOT NULL,
          requested_window TEXT NOT NULL,
          priority TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (report_id) REFERENCES waste_reports(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS recycling_points (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          city TEXT NOT NULL,
          suburb TEXT NOT NULL,
          accepted_categories_json TEXT NOT NULL,
          operating_hours TEXT NOT NULL,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS gps_tracking (
          id TEXT PRIMARY KEY,
          vehicle_id TEXT NOT NULL,
          team_user_id TEXT,
          report_id TEXT,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL,
          accuracy_m REAL,
          recorded_at TEXT NOT NULL,
          FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS status_history (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          from_status TEXT,
          to_status TEXT NOT NULL,
          changed_by TEXT NOT NULL,
          role TEXT NOT NULL,
          note TEXT NOT NULL,
          timestamp TEXT NOT NULL,
          FOREIGN KEY (report_id) REFERENCES waste_reports(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          recipient_user_id TEXT,
          recipient_role TEXT,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          related_report_id TEXT,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS feedback (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          author TEXT NOT NULL,
          rating INTEGER NOT NULL,
          comment TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (report_id) REFERENCES waste_reports(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          actor TEXT NOT NULL,
          role TEXT NOT NULL,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          detail TEXT NOT NULL,
          timestamp TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS progress_register (
          id TEXT PRIMARY KEY,
          module TEXT NOT NULL,
          capability TEXT NOT NULL,
          status TEXT NOT NULL,
          stack_alignment TEXT NOT NULL,
          notes TEXT NOT NULL
        );
      `);
    },
  },
  {
    id: '002_seed_zimbabwe_baseline',
    description: 'Seed standard 10 waste categories, Harare vehicles, recycling points, baseline reports, and progress register',
    up: () => {
      const catInsert = db.prepare(`
        INSERT OR IGNORE INTO waste_categories (id, name, hazard_level, recyclable_flag, handling_protocol)
        VALUES (?, ?, ?, ?, ?)
      `);
      const categories: [string, string, string, number, string][] = [
        ['cat-plastic', 'Plastic', 'Low', 1, 'Sort PET/HDPE polymers and compress for buy-back recovery.'],
        ['cat-paper', 'Paper', 'Low', 1, 'Keep dry and bundle separately from organic refuse.'],
        ['cat-cardboard', 'Cardboard', 'Low', 1, 'Flatten corrugated cartons prior to baling.'],
        ['cat-glass', 'Glass', 'Medium', 1, 'Handle with cut-resistant gloves; avoid shattering in transit.'],
        ['cat-metal', 'Metal', 'Medium', 1, 'Segregate ferrous and aluminium scrap for metal recovery.'],
        ['cat-organic', 'Organic waste', 'Medium', 0, 'Prioritise rapid collection to prevent vector breeding and leachate.'],
        ['cat-ewaste', 'Electronic waste', 'High', 1, 'Prevent CRT breakage or cable burning; transfer to EMA-licensed recycler.'],
        ['cat-hazardous', 'Hazardous waste', 'Critical', 0, 'Do not approach or touch; isolate perimeter and notify EMA/fire hazmat desk.'],
        ['cat-general', 'General waste', 'Low', 0, 'Standard municipal compactor collection.'],
        ['cat-mixed', 'Mixed waste', 'Medium', 0, 'Sort high-value recyclables at transfer station before landfilling.'],
      ];
      for (const c of categories) {
        catInsert.run(...c);
      }

      const vehInsert = db.prepare(`
        INSERT OR IGNORE INTO vehicles
        (id, registration, call_sign, type, capacity_kg, current_load_kg, driver_name, crew_size, status, depot_name, latitude, longitude)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      vehInsert.run('veh-001', 'AFD 4821', 'HRE-COMP-01', 'Compactor Truck', 8000, 1200, 'Tatenda Gomo', 4, 'Available', 'Kelvin Road Municipal Works Depot', -17.8442, 31.0458);
      vehInsert.run('veh-002', 'AEZ 9104', 'HRE-SKIP-02', 'Skip Loader', 6500, 940, 'Bhekinkosi Dube', 3, 'En Route', 'Kelvin Road Municipal Works Depot', -17.8355, 31.0432);
      vehInsert.run('veh-003', 'AFK 2279', 'HRE-EWASTE-03', 'E-Waste Van', 2500, 0, 'Simbarashe Shava', 2, 'Available', 'Kelvin Road Municipal Works Depot', -17.8442, 31.0458);

      const recInsert = db.prepare(`
        INSERT OR IGNORE INTO recycling_points
        (id, name, city, suburb, accepted_categories_json, operating_hours, latitude, longitude)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      recInsert.run('rec-001', 'Mbare Material Recovery Cooperative', 'Harare', 'Mbare', JSON.stringify(['Plastic', 'Glass', 'Metal', 'Cardboard']), 'Mon–Sat 07:30–17:00', -17.8615, 31.0318);
      recInsert.run('rec-002', 'Avondale Community Buy-Back Centre', 'Harare', 'Avondale', JSON.stringify(['Plastic', 'Glass', 'Paper', 'Cardboard']), 'Mon–Sat 08:00–16:30', -17.8004, 31.0389);
      recInsert.run('rec-003', 'Workington Certified E-Waste Depot', 'Harare', 'Workington', JSON.stringify(['Electronic waste', 'Metal']), 'Mon–Fri 08:00–16:00', -17.8522, 31.0124);
      recInsert.run('rec-004', 'Bulawayo Belmont Recycling Hub', 'Bulawayo', 'Belmont', JSON.stringify(['Plastic', 'Metal', 'Cardboard', 'Glass']), 'Mon–Sat 08:00–17:00', -20.1684, 28.5912);

      // Seed initial sample reports only if table is empty
      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM waste_reports').get() as { cnt: number };
      if (countRow.cnt === 0) {
        const repInsert = db.prepare(`
          INSERT INTO waste_reports (
            id, reference_code, resident_id, reported_by, title, description, report_type, waste_category,
            quantity_estimate, estimated_weight_kg, severity, priority, status, city, suburb, ward, landmarks,
            photo_lat, photo_lng, photo_captured_at, photo_location_source,
            submission_lat, submission_lng, submission_accuracy_m,
            confirmed_lat, confirmed_lng, confirmed_address, location_confirmed_at,
            image_url, assigned_vehicle_id, route_plan_id, collection_instructions,
            collection_evidence_note, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        repInsert.run(
          'rep-001', 'PD-HRE-2026-014', null, 'Tendai Moyo (Resident)',
          'Roadside storm drain plastic & beverage bottle dumping',
          'Accumulated PET bottles, polythene carrier bags, and takeaway packaging blocking the concrete stormwater culvert along Remembrance Drive.',
          'Illegal dumping', 'Plastic', 'Approx. 185 kg (12 sacks)', 185, 'High', 'High', 'Verified',
          'Harare', 'Mbare', 'Ward 4', 'Near Remembrance Drive storm drain culvert',
          -17.8578, 31.0365, '2026-12-03T07:12:00.000Z', 'Camera Capture GPS',
          -17.8579, 31.0366, 14,
          -17.8578, 31.0365, 'Remembrance Drive, Mbare, Harare', '2026-12-03T07:15:00.000Z',
          '/src/assets/images/waste_plastic_bottles_dump_1796330402240.jpg', null, null,
          'Clear drain edge before next rainfall; separate PET bottles for Mbare Recovery Co-op.',
          null, '2026-12-03T07:15:00.000Z', '2026-12-03T08:05:00.000Z',
        );

        repInsert.run(
          'rep-002', 'PD-HRE-2026-015', null, 'Rumbidzai Chikwanda (Market Supervisor)',
          'Overflowing 6-cubic-metre municipal skip bin at Market Street',
          'Municipal skip container exceeding capacity with cardboard cartons, organic vegetable trimmings, and mixed retail refuse spilling onto pedestrian walkway.',
          'Overflowing bins', 'Mixed waste', 'Approx. 940 kg (Full 6m3 skip)', 940, 'Critical', 'Urgent', 'Assigned',
          'Harare', 'Harare CBD (Copacabana)', 'Ward 6', 'Market Street adjacent to Copacabana terminus',
          -17.8321, 31.0419, '2026-12-03T06:38:00.000Z', 'Camera Capture GPS',
          -17.8323, 31.0421, 18,
          -17.8321, 31.0419, 'Market Street, Copacabana, Harare CBD', '2026-12-03T06:40:00.000Z',
          '/src/assets/images/waste_overflowing_municipal_bin_1796330403255.jpg', 'veh-002', 'rt-001',
          'Swap full 6m3 skip and sweep pavement apron.',
          null, '2026-12-03T06:40:00.000Z', '2026-12-03T08:30:00.000Z',
        );

        repInsert.run(
          'rep-003', 'PD-HRE-2026-016', null, 'Farai Ndlovu (Environmental Warden)',
          'Uncontrolled electronic waste & CRT monitor stockpile',
          'Discarded CRT monitors, printed circuit boards, and stripped copper wiring dumped on open ground near light-industrial perimeter fence.',
          'Electronic waste', 'Electronic waste', 'Approx. 420 kg (Palletised e-waste)', 420, 'High', 'High', 'Pending Review',
          'Harare', 'Workington Industrial', 'Ward 11', 'Behind light-industrial perimeter fence off Coventry Rd',
          null, null, null, 'Original photograph location unavailable',
          -17.8492, 31.0190, 22,
          -17.8489, 31.0185, 'Coventry Road Industrial Belt, Workington, Harare', '2026-12-03T09:10:00.000Z',
          '/src/assets/images/waste_ewaste_scrap_pile_1796330402437.jpg', null, null,
          'Dispatch E-Waste Van with cut-resistant gloves and goggles; keep CRT glass intact.',
          null, '2026-12-03T09:10:00.000Z', '2026-12-03T09:10:00.000Z',
        );

        repInsert.run(
          'rep-004', 'PD-HRE-2026-017', null, 'Nyasha Mutasa (Resident)',
          'Avondale shopping precinct recycling cage overflow',
          'Clear glass beverage bottles and flattened HDPE containers piled beside the Avondale community drop-off cage.',
          'Roadside waste', 'Glass', 'Approx. 140 kg', 140, 'Medium', 'Medium', 'Verified',
          'Harare', 'Avondale', 'Ward 7', 'Avondale Shopping Centre service lane',
          null, null, null, 'Original photograph location unavailable',
          -17.8018, 31.0362, 25,
          -17.8018, 31.0362, 'King George Road, Avondale, Harare', '2026-12-03T09:45:00.000Z',
          '/src/assets/images/waste_plastic_bottles_dump_1796330402240.jpg', null, null,
          'Load glass and HDPE separately for Avondale Buy-Back Centre.',
          null, '2026-12-03T09:45:00.000Z', '2026-12-03T10:00:00.000Z',
        );

        repInsert.run(
          'rep-005', 'PD-HRE-2026-018', null, 'Chipo Ncube (Resident)',
          'Glen View 3 open-stand illegal domestic dumping',
          'Mixed household plastic, ash, and scrap metal deposited on vacant municipal reserve corner.',
          'Illegal dumping', 'Mixed waste', 'Approx. 260 kg', 260, 'Medium', 'Medium', 'Collected',
          'Harare', 'Glen View 3', 'Ward 31', 'Vacant stand near Glen View 3 clinic',
          -17.9042, 30.9461, '2026-12-02T14:18:00.000Z', 'EXIF GPS',
          -17.9044, 30.9462, 16,
          -17.9042, 30.9461, 'Glen View 3 Reserve, Harare', '2026-12-02T14:20:00.000Z',
          '/src/assets/images/waste_plastic_bottles_dump_1796330402240.jpg', 'veh-001', null,
          'Standard open-ground clearance.',
          'Cleared by HRE-COMP-01; 260 kg transferred to Pomona MRF.',
          '2026-12-02T14:20:00.000Z', '2026-12-03T07:50:00.000Z',
        );

        // Seed initial route plan rt-001 for rep-002
        db.prepare(`
          INSERT OR IGNORE INTO route_plans (
            id, plan_code, vehicle_id, vehicle_call_sign, depot_name, depot_lat, depot_lng,
            disposal_site_name, disposal_lat, disposal_lng, total_distance_km, estimated_duration_min,
            estimated_fuel_litres, total_load_kg, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          'rt-001', 'RP-2026-1203-A', 'veh-002', 'HRE-SKIP-02',
          'Kelvin Road Municipal Works Depot', -17.8442, 31.0458,
          'Pomona Waste Management & Recovery Facility', -17.7345, 31.0631,
          12.6, 42, 4.4, 940, 'Active', '2026-12-03T08:30:00.000Z',
        );

        db.prepare(`
          INSERT OR IGNORE INTO route_stops (
            id, route_plan_id, report_id, sequence_no, suburb, confirmed_address, waste_category,
            priority, severity, estimated_weight_kg, latitude, longitude, distance_from_prev_km, eta_minutes, completed
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          'stop-001', 'rt-001', 'rep-002', 1, 'Harare CBD (Copacabana)',
          'Market Street, Copacabana, Harare CBD', 'Mixed waste', 'Urgent', 'Critical',
          940, -17.8321, 31.0419, 1.4, 8, 0,
        );

        // Link route plan foreign key on rep-002? Notice rep-002 inserted before rt-001 would fail FK if enforced!
      }

      // Seed progress register
      const progInsert = db.prepare(`
        INSERT OR IGNORE INTO progress_register (id, module, capability, status, stack_alignment, notes)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const progressItems: [string, string, string, string, string, string][] = [
        ['prg-01', 'Three-Role Authentication & RBAC', 'SQLite scrypt hashing, rate limiting, CSRF protection, session expiry, and optional Admin TOTP MFA', 'Implemented', 'Express + Node crypto + SQLite', 'Public signup restricted to Residents; Collection Teams provisioned by Administrators.'],
        ['prg-02', 'Camera Capture, EXIF & 3-Tier GPS', 'MediaDevices rear camera capture, Canvas compression, EXIF GPS extraction, and separate photo/submission/confirmed locations', 'Implemented', 'MediaDevices + exifr + Leaflet + OpenStreetMap', 'Masks resident submission coordinates from collection teams and public views.'],
        ['prg-03', 'AI Waste Identification', 'Multimodal Gemini waste classification across 10 categories with hazardous safety guidance and manual fallback', 'Implemented', '@google/genai (gemini-4-hydrogen)', 'Falls back gracefully to manual classification if API is unreachable.'],
        ['prg-04', 'Route Optimisation & Fleet Dispatch', 'Nearest-neighbour + severity/priority weighted sequencing with collection completion evidence', 'Implemented', 'Server-side VRP solver + Leaflet polylines', 'Upgradable to Python Google OR-Tools CVRPTW in Flask production stack.'],
        ['prg-05', 'SQLite Relational Database & Migrations', '18 normalized tables with foreign keys, indexes, and versioned schema migrations', 'Implemented', 'node:sqlite (DatabaseSync)', 'Compatible with MySQL target schema in Analytics & Registers.'],
        ['prg-06', 'Outbound SMTP Email Recovery', 'Automated email dispatch for password reset tokens', 'Pending', 'Nodemailer / SMTP provider', 'Administrator-assisted password reset active as immediate operational fallback.'],
        ['prg-07', 'Municipal Authority Pilot Integration', 'Live OBD vehicle telemetry feeds from Zimbabwean municipalities', 'Pending', 'Fleet telemetry webhook', 'Awaiting formal municipal partnership agreements.'],
      ];
      for (const p of progressItems) {
        progInsert.run(...p);
      }
    },
  },
  {
    id: '003_seed_sample_accounts',
    description: 'Seed sample Resident, Collection Team, and Administrator accounts for portal evaluation',
    up: () => {
      const now = new Date().toISOString();
      const randomScryptHash = () => {
        const secret = crypto.randomBytes(24).toString('hex');
        const salt = crypto.randomBytes(16).toString('hex');
        const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
        return `${salt}:${derived}`;
      };

      const insertUser = db.prepare(`
        INSERT OR IGNORE INTO users (
          id, full_name, email, employee_id, phone, password_hash, role, ward, city,
          assigned_vehicle_id, mfa_enabled, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
      `);

      insertUser.run(
        'usr-sample-resident',
        'Rudo Chikomo (Sample Resident)',
        'resident.sample@pixeldebris.zw',
        null,
        '+263 77 241 8810',
        randomScryptHash(),
        'resident',
        'Ward 4',
        'Harare',
        null,
        now,
        now,
      );

      insertUser.run(
        'usr-sample-crew',
        'Bhekinkosi Dube (Sample Crew)',
        'crew.sample@pixeldebris.zw',
        'CREW-001',
        '+263 71 504 2291',
        randomScryptHash(),
        'collection_team',
        'Ward 6',
        'Harare',
        'veh-002',
        now,
        now,
      );

      insertUser.run(
        'usr-sample-admin',
        'Tatenda Mupfumi (Sample Admin)',
        'admin.sample@pixeldebris.zw',
        null,
        '+263 24 275 1100',
        randomScryptHash(),
        'administrator',
        'Headquarters',
        'Harare',
        null,
        now,
        now,
      );

      // Link baseline reports to the sample accounts so sample dashboards have immediate data
      db.prepare(
        "UPDATE waste_reports SET resident_id = 'usr-sample-resident' WHERE id IN ('rep-001', 'rep-004') AND resident_id IS NULL",
      ).run();
      db.prepare(
        "UPDATE waste_reports SET assigned_team_user_id = 'usr-sample-crew' WHERE id = 'rep-002' AND assigned_team_user_id IS NULL",
      ).run();
    },
  },
];

export function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  // Temporarily disable FK checks during seed migration 002 if ordering references route_plans
  const checkStmt = db.prepare('SELECT id FROM schema_migrations WHERE id = ?');
  const insertStmt = db.prepare(
    'INSERT INTO schema_migrations (id, description, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of migrations) {
    const existing = checkStmt.get(migration.id);
    if (!existing) {
      db.exec('PRAGMA foreign_keys = OFF;');
      try {
        db.exec('BEGIN;');
        migration.up();
        insertStmt.run(migration.id, migration.description, new Date().toISOString());
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      } finally {
        db.exec('PRAGMA foreign_keys = ON;');
      }
    }
  }
}
