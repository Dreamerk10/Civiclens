# CivicLens — Module 3 & 4 Architecture: Data Model Schema & Screen-Level User Flows

> **Scope**: Turns **Module 3 (Rewards People Actually Want)** and **Module 4 (Social & Viral Layer)** of the Clean India spec into an implementation-ready relational schema and screen-level user flows integrated into the existing **CivicLens** stack (`FastAPI + SQLAlchemy 2 + React/TypeScript + Capacitor`).
>
> **Delivery split**:
> - **Implemented in MVP Step 1–2 (this release)**: Swachh Points Wallet (`3.1`), Tier System & Badges (`3.2`), Leaderboards (`3.4`), Anti-Gaming Guardrails (`3.5`), Impact Cards 1:1 & 9:16 (`4.1`), Hashtag & Campaign Engine (`4.6`), plus Before/After Cleanup Proofs, Adopt-a-Spot (`+20 pts/wk`), Team Quests (`+15 pts`), and Referral Codes (`+25 pts`).
> - **Phase 2 Blueprint (documented below for Step 3–5)**: Rewards Store Redemptions (`3.3`), Before/After Reels (`4.2`), Challenge Chains (`4.3`), Civic Selfie Wall (`4.4`), and WhatsApp Bot Channel (`4.5`).

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    users ||--o{ reports : "submits"
    users ||--o{ point_ledger : "earns or reverses"
    users ||--o{ cleanup_submissions : "completes"
    users ||--o{ adopted_spots : "adopts"
    users ||--o{ quest_members : "joins"
    users ||--o{ anti_gaming_flags : "flagged by"
    users ||--o{ impact_shares : "shares"
    reports ||--o{ cleanup_submissions : "resolved via"
    reports ||--o{ report_events : "timeline"
    reports ||--o{ upvotes : "backed by"
    reports ||--o{ resolution_reviews : "verified by"
    cleanup_submissions ||--o{ cleanup_peer_votes : "peer reviewed"
    adopted_spots ||--o{ spot_checkins : "weekly upkeep"
    team_quests ||--o{ quest_members : "participants"
    users ||--o{ reward_redemptions : "redeems (Phase 2)"
    rewards_catalog ||--o{ reward_redemptions : "fulfilled via (Phase 2)"
    cleanup_submissions ||--o{ challenge_chains : "triggers (Phase 2)"
```

---

## 2. Data Model Schema (MVP Step 1–2 + Phase 2 Blueprint)

### 2.1 Extensions to Existing CivicLens Tables

#### `users` (existing table in [models.py](file:///c:/Users/Harshit%20Singh/Downloads/Civiclens-updated/civiclens/backend/app/models.py))
| Column | Type | Default / Constraint | Purpose |
|---|---|---|---|
| `referral_code` | `String(16)` | `UNIQUE, INDEX` | User's shareable invite code (e.g., `CL-AARAV7`). |
| `referred_by_id` | `Integer` | `FK -> users.id, NULL` | Tracks who referred this account (awards `+25 pts` once). |
| `ward` | `String(80)` | `"Ward 9"` | Hyperlocal leaderboard & quest scoping (Pitfall #5). |
| `city` | `String(80)` | `"Raipur"` | City leaderboard & Impact Card rank context. |
| `state` | `String(80)` | `"Chhattisgarh"` | State leaderboard grouping. |
| `segment` | `Enum(UserSegment)` | `individual` | `individual \| school \| company \| rwa` (3.4 segments). |
| `org_name` | `String(120)` | `""` | School, company, or RWA name when applicable. |
| `points_balance` | `Integer` | `0` | Current spendable Swachh Points (cached from ledger). |
| `lifetime_points` | `Integer` | `0` | Cumulative non-reversed earned points for Tier calculation. |
| `fraud_strikes` | `Integer` | `0` | Incremented on confirmed fraud reversals (3.5). |
| `is_flagged` | `Boolean` | `False` | Auto-set `True` at `>= 3` strikes; suspends point earning. |
| `public_anonymous` | `Boolean` | `False` | Pitfall #7 privacy toggle (masks name on public leaderboards/cards). |

#### `reports` (existing table in [models.py](file:///c:/Users/Harshit%20Singh/Downloads/Civiclens-updated/civiclens/backend/app/models.py))
| Column | Type | Default / Constraint | Purpose |
|---|---|---|---|
| `image_sha256` | `String(64)` | `"", INDEX` | Exact duplicate image hash detection (3.5). |
| `image_dhash` | `String(16)` | `"", INDEX` | Perceptual 64-bit dHash to catch re-saved/cropped duplicates. |
| `after_image_path` | `String(255)` | `NULL` | Latest verified cleanup/resolution photo for Before/After cards (4.1). |
| `is_duplicate` | `Boolean` | `False` | Set when matching photo or `< 50m` + same category in 24h; suppresses report points. |
| `duplicate_of_id` | `Integer` | `FK -> reports.id, NULL` | Links duplicate report to original ticket. |
| `ward` | `String(80)` | `""` | Derived/stored ward label for local rankings. |
| `city` | `String(80)` | `"Raipur"` | City attribution for impact feeds and leaderboards. |
| `state` | `String(80)` | `"Chhattisgarh"` | State attribution. |

---

### 2.2 New MVP Step 1–2 Tables

#### `point_ledger` (3.1 Wallet, 3.2 Tiers, 3.5 Reversals)
Immutable append-only accounting table. Wallet balance = `SUM(delta)` where `status = 'posted'`.
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `Integer` | `PK` | |
| `user_id` | `Integer` | `FK -> users.id, INDEX` | Wallet owner. |
| `delta` | `Integer` | `NOT NULL` | `+10`, `+50..200`, `+20`, `+25`, `+15`, or negative on reversal/redemption. |
| `action_type` | `String(32)` | `NOT NULL, INDEX` | `report_submit \| cleanup_complete \| adopt_spot_upkeep \| referral_bonus \| quest_join \| peer_verify \| reversal \| redemption \| expiry` |
| `status` | `Enum(LedgerStatus)` | `posted` | `posted \| held \| reversed`. High-point cleanups start `held` until verified. |
| `source_type` | `String(32)` | `""` | `report \| cleanup \| spot_checkin \| user \| quest \| manual` |
| `source_id` | `Integer` | `NULL` | Primary key of originating record. |
| `description` | `String(255)` | `NOT NULL` | Human-readable ledger line shown in Wallet UI. |
| `expires_at` | `DateTime(tz)` | `NULL` | Set to `created_at + 180d` on positive earns for expiring-points indicator. |
| `reversed_entry_id` | `Integer` | `FK -> point_ledger.id, NULL` | Points back to original entry when reversed for fraud. |
| `created_by_id` | `Integer` | `FK -> users.id, NULL` | Official/admin who approved or reversed. |
| `created_at` | `DateTime(tz)` | `utcnow, INDEX` | Used for Weekly (`ISO week`) & Monthly leaderboard windows. |

#### `cleanup_submissions` & `cleanup_peer_votes` (3.1, 3.5, 4.1)
| Table | Key Columns | Purpose |
|---|---|---|
| `cleanup_submissions` | `id`, `report_id (FK, NULL)`, `user_id (FK)`, `before_image_path`, `after_image_path`, `after_image_sha256`, `after_image_dhash`, `difficulty (easy=50, medium=100, hard=150, critical=200)`, `points_awarded`, `waste_kg_estimate (Float)`, `latitude`, `longitude`, `distance_meters`, `geofence_ok`, `duplicate_photo`, `verification_status (pending \| verified \| rejected)`, `peer_approvals`, `peer_rejections`, `verified_by_id`, `notes`, `created_at`, `verified_at` | Stores citizen/group clean-up proof with before/after imagery and geofence validation. Cleanups `>= 100 pts` (`medium`/`hard`/`critical`) stay `pending` (`held` ledger) until verified by an official OR `>= 2` independent peers; `easy` (`50 pts`) with clean geofence + unique photo posts immediately (still reversible). |
| `cleanup_peer_votes` | `id`, `cleanup_id (FK)`, `user_id (FK)`, `approved (Bool)`, `comment`, `created_at`; `UNIQUE(cleanup_id, user_id)` | Prevents self-verification (`user_id != cleanup.user_id`) and double voting. `2` approvals auto-verify & release held points; `2` rejections auto-flag for staff audit. |

#### `adopted_spots` & `spot_checkins` (3.1 Adopt-a-Spot)
| Table | Key Columns | Purpose |
|---|---|---|
| `adopted_spots` | `id`, `user_id (FK)`, `name`, `address`, `ward`, `latitude`, `longitude`, `last_checkin_at`, `created_at` | Citizen/RWA/School recurring upkeep target. |
| `spot_checkins` | `id`, `spot_id (FK)`, `user_id (FK)`, `image_path`, `image_sha256`, `latitude`, `longitude`, `distance_meters`, `geofence_ok`, `points_awarded (20 or 0)`, `note`, `created_at` | Enforces `<= 1` rewarded check-in per 7 days per spot (`+20 pts/week`) + geofence (`<= 250m`) + unique photo hash. |

#### `team_quests` & `quest_members` (3.1, 4.6)
| Table | Key Columns | Purpose |
|---|---|---|
| `team_quests` | `id`, `slug (UNIQUE)`, `title`, `description`, `ward`, `city`, `hashtag`, `target_cleanups`, `reward_points (15)`, `starts_at`, `ends_at`, `is_active` | Neighborhood/weekend clean-up drives tied to campaign hashtags. |
| `quest_members` | `id`, `quest_id (FK)`, `user_id (FK)`, `joined_at`; `UNIQUE(quest_id, user_id)` | Awards `+15 pts` once per quest join. |

#### `anti_gaming_flags` (3.5)
| Column | Type | Purpose |
|---|---|---|
| `id` | `Integer PK` | |
| `user_id` | `Integer FK -> users.id` | User whose action triggered guardrail. |
| `entity_type` | `String(32)` | `report \| cleanup \| spot_checkin \| referral` |
| `entity_id` | `Integer` | Reference record ID. |
| `flag_type` | `String(40)` | `duplicate_photo \| duplicate_location \| geofence_mismatch \| self_referral \| fraud_reversal` |
| `severity` | `String(16)` | `warn \| block \| strike` |
| `details` | `String(255)` | Diagnostic evidence (e.g. `412m from report location (limit 250m)`). |
| `resolved` | `Boolean` | Staff audit state. |
| `created_at` | `DateTime(tz)` | |

#### `campaign_hashtags` & `impact_shares` (4.1, 4.6)
| Table | Key Columns | Purpose |
|---|---|---|
| `campaign_hashtags` | `id`, `tag`, `title`, `category_key (NULL)`, `is_active`, `priority` | Powers auto-suggested tags (`#CleanIndiaWeekend`, `#PloggingChallenge`, `#MyStreetMyPride`, `#CleanIndia`). |
| `impact_shares` | `id`, `user_id (FK)`, `report_id (FK, NULL)`, `cleanup_id (FK, NULL)`, `template (square_1_1 \| story_9_16)`, `channel (download \| whatsapp \| instagram \| x \| native)`, `hashtags`, `created_at` | Tracks viral loop shares without leaking private coordinates. |

---

### 2.3 Phase 2 Blueprint Tables (Module 3.3 & 4.2–4.5)

| Feature | Tables & Key Columns | Guardrails |
|---|---|---|
| **3.3 Rewards Store** | `rewards_catalog(id, title, partner_name, category[civic\|transit\|lifestyle\|education\|recognition], points_cost, min_tier, stock_remaining, fulfillment_sla_hours, terms, is_active)`<br>`reward_redemptions(id, user_id, reward_id, points_spent, ledger_entry_id, voucher_code, status[requested\|approved\|fulfilled\|expired\|refunded], fulfilled_at, created_at)` | **Pitfall #10**: Atomic transaction deducts points + decrements stock; public fulfillment SLA tracking; automatic point refund if partner fails to fulfill. |
| **4.2 Before/After Reels** | `impact_reels(id, cleanup_id, user_id, audio_track_key, location_tag, hashtags, duration_sec, render_status[queued\|ready\|failed], video_url, created_at)` | Asynchronous worker (`ffmpeg` / canvas WebM->MP4) with blurred residential addresses if `public_anonymous=True`. |
| **4.3 Challenge Chains** | `challenge_chains(id, root_cleanup_id, initiator_id, chain_depth, expires_at, created_at)`<br>`challenge_nominations(id, chain_id, nominator_id, nominee_contact_hash, nominee_user_id, quest_id, status[sent\|accepted\|completed\|expired], accepted_at)` | 7-day TTL (`expires_at = created_at + 7d`); visible chain counter; caps bonus points per chain to prevent spam rings. |
| **4.4 Civic Selfie Wall** | `selfie_posts(id, user_id, cleanup_id, image_path, caption, ward, city, moderation_status[pending\|approved\|removed], likes_count, cheers_count, created_at)`<br>`selfie_reactions(id, post_id, user_id, kind[like\|cheer], comment, is_hidden)` | **Pitfall #4 & #7**: Highlights sanitation workers alongside citizens; strips EXIF GPS & hides exact home coords; staff moderation controls. |
| **4.5 WhatsApp Bot** | `whatsapp_sessions(id, wa_phone_hash, user_id, state[awaiting_photo\|awaiting_category\|awaiting_location\|idle], pending_image_path, draft_category_key, updated_at)`<br>`whatsapp_messages(id, session_id, direction[in\|out], wa_message_id, payload_json, created_at)` | **Pitfall #8**: Zero-install flow: photo -> AI/quick reply category -> creates standard `Report` -> returns `CL-YYMMDD-XXXX` + SLA + Impact Card PNG. |

---

## 3. Tier Calculation & Pitfalls Matrix

### Tier Thresholds (based on `lifetime_points`)
| Tier | Points Range | Perks |
|---|---|---|
| **Volunteer** | `0 – 500` | Basic civic badges |
| **Changemaker** | `501 – 2,000` | Discount coupons & local partner perks |
| **Swachh Champion** | `2,001 – 5,000` | Metro/bus pass eligibility, priority quests |
| **Clean India Ambassador** | `5,001+` (`5,000+`) | Certificate, featured profile, municipal recognition |

### How Existing + New Flows Mitigate the 10 Pitfalls
1. **Not just a complaint box**: Existing SLA ladder (`Ward Officer -> Municipal Commissioner`) + `CleanupSubmission` Before/After proof closes every loop publicly.
2. **Officials as partners**: Existing `ConsolePage` + staff verification queue lets officers verify cleanups and share wins rather than being shamed.
3. **Tangible rewards**: Points balance vs. lifetime tier separation protects tier status upon redemption; ledger tracks expirations transparently.
4. **Sanitation workers included**: Officials/field crews can co-verify cleanups and earn recognition on cards & leaderboards.
5. **Hyperlocal density**: Ward-level filters (`Ward 9`, etc.), Adopt-a-Spot, and local Team Quests seed density ward-by-ward.
6. **Anti-gaming**: SHA-256 + dHash duplicate image detection, 250 m Haversine geofence, peer quorum for `>= 100 pts`, and staff fraud reversal with 3-strike flagging.
7. **Privacy**: `public_anonymous` mode hides names on leaderboards/cards; server re-encodes every JPEG (`_save_jpeg`) stripping EXIF GPS; Impact Cards display ward/landmark, never exact home coordinates.
8. **WhatsApp-first reach**: One-tap WhatsApp deep-link share + PNG export on every Impact Card (and webhook flow in Phase 2).
9. **Visible impact**: Before/After split view + live community verification counts + weekly/monthly rankings baked into Impact Cards.
10. **Reliable rewards**: Immutable `PointLedger` audit trail ensures balances and redemptions are deterministic and reversible on partner failure.

---

## 4. Screen-Level User Flows (Module 3 & Module 4)

### Flow A: Report Submission -> Anti-Gaming Check -> Points & Impact Card (`3.1`, `3.5`, `4.1`, `4.6`)
1. **Screen: `ReportPage` (`/report`)**
   - Step 1 (*Capture*): User takes photo or selects from gallery; GPS watch locks coordinates (`native.ts`).
   - Step 2 (*Analyse*): `POST /api/classify` runs ONNX model or routes to triage.
   - Step 3 (*Confirm*): User confirms category, landmark, and optional details, then taps **Submit report** (`POST /api/reports`).
   - **Backend Guardrails**:
     - Compute `image_sha256` & `image_dhash`.
     - Check duplicates: matching photo hash in 24h OR same category within `50 m` in 24h.
     - If clean & user is not `is_flagged`: post `+10 pts` (`action_type='report_submit'`, `expires_at=+180d`) and update `points_balance` / `lifetime_points`.
     - If duplicate: still log report for ops visibility (`is_duplicate=True`), award `0 pts`, insert `AntiGamingFlag`, and return `points_awarded=0` + `reward_note`.
   - Step 4 (*Done*): Ticket confirmation card shows `CL-YYMMDD-XXXX`, `+10 Swachh Points` pill (or duplicate warning), and primary CTA **"Share Impact Card"** which opens the **Impact Card Sheet** (`1:1` & `9:16` preview + hashtags + Download/WhatsApp/X/Native Share).

### Flow B: Before/After Clean-up Proof -> Verification -> High-Value Points (`3.1`, `3.5`, `4.1`)
1. **Screen: `ReportDetailPage` (`/reports/:id`)**
   - Citizen or volunteer taps **"Log Clean-up Proof"** sheet.
   - Uploads *After* photo, selects difficulty (`Easy 50` / `Medium 100` / `Hard 150` / `Critical 200`), optional waste removed (`kg`), and attaches live GPS.
   - `POST /api/reports/{id}/cleanups`:
     - Checks photo uniqueness vs `before` and previous uploads + Haversine geofence (`<= 250 m` from report coordinates when both exist).
     - `Easy (50 pts)` with clean checks posts immediately (`verification_status='verified'`).
     - `Medium+ (100–200 pts)` or flagged geofence enters `verification_status='pending'` with `ledger.status='held'`.
   - **Peer / Official Verification**:
     - Other citizens (`user.id != cleanup.user_id`) see **"Verify Clean-up"** buttons (`Approve` / `Flag`) on `ReportDetailPage` (`POST /api/rewards/cleanups/{id}/verify`). At `2` peer approvals, held points automatically release (`posted`) and report shows Before/After comparison.
     - Staff (`ConsolePage` / `ReportDetailPage`) can verify or reject in 1 tap (`POST /api/rewards/cleanups/{id}/official-verify`).
   - Once submitted/verified, **"Share Before/After Impact Card"** opens with side-by-side Before/After imagery and `"I cleaned 2kg plastic..."` caption.

### Flow C: Swachh Points Wallet, Streaks, Adopt-a-Spot & Team Quests (`3.1`, `3.2`, `3.4`)
1. **Screen: `RewardsPage` (`/rewards`) — accessible from bottom Dock & Sidebar**
   - **Wallet Hero Card**: Displays total `points_balance`, current **Tier** badge (`Volunteer` → `Clean India Ambassador`), progress bar to next tier, `weekly_streak` flame counter, `points_expiring` (next 30 days), and unlocked perks.
   - **Earn Actions**:
     - **Adopt-a-Spot**: Adopt a spot (`POST /api/rewards/spots`) + weekly photo check-in (`POST /api/rewards/spots/{id}/checkin`, `+20 pts/week`, 7-day cooldown + geofence + duplicate check).
     - **Team Quests**: Active local drives with hashtag & goal bar; 1-tap **"Join quest (+15 pts)"** (`POST /api/rewards/quests/{id}/join`).
     - **Refer a Friend**: Displays personal `referral_code` + WhatsApp invite button (`+25 pts` when friend signs up on `/register?ref=CODE`).
   - **Leaderboards Tab**:
     - 3 filters: **Level** (`Ward | City | State | National`), **Segment** (`All | Individual | School | Company | RWA`), **Cadence** (`Weekly | Monthly`).
     - Fetches `GET /api/rewards/leaderboard` and highlights current user's rank.
   - **Ledger & Badges Tab**:
     - Chronological `PointLedger` entries (`posted`, `held`, `reversed`, expiry date) + Civic Badges grid.

### Flow D: Impact Card Generator (`4.1`, `4.6`)
1. **Component: `ImpactCardSheet` (triggered from `ReportPage` Done, `ReportDetailPage`, `RewardsPage`)**
   - Fetches `GET /api/impact/card-data?report_id=...&cleanup_id=...` -> receives live `city_rank`, `ward_rank`, `citizens_joined_this_week`, `team_name`, `before_image_url`, `after_image_url`, `headline`, and suggested campaign hashtags (`#CleanIndia`, `#CleanIndiaWeekend`, `#PloggingChallenge`, `#MyStreetMyPride`).
   - User toggles **Format**: `1:1 Post` (`1080×1080`) vs `9:16 Story` (`1080×1920`), toggles editable hashtags & optional anonymization.
   - Client renders high-DPI PNG via HTML5 `<canvas>` and offers:
     - **Download PNG**
     - **Share to WhatsApp** (`wa.me/?text=...` + native file share on mobile/Capacitor)
     - **Share to X / Instagram** (native Web Share API file share or copy-caption + download)
   - Logs telemetry via `POST /api/impact/shares`.

### Flow E: Staff Anti-Gaming & Verification Queue (`3.5` in `ConsolePage`)
1. **Screen: `ConsolePage` (`/console`) — Staff Tab: `Verification & Trust`**
   - Lists `pending` high-point clean-ups and open `AntiGamingFlag` alerts.
   - Staff can **Approve & Release Points**, **Reject**, or **Reverse Fraudulent Points** (`POST /api/rewards/ledger/{entry_id}/reverse`), which posts a negative reversal entry, increments `fraud_strikes`, and flags repeat offenders (`fraud_strikes >= 3`).
