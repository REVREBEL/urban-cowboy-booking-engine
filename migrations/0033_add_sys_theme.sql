-- d1-migration: apply-once
-- System-managed per-tenant custom themes. Hostnames resolve tenants, not themes.
-- NULL tenant_id is reserved for the platform default; no tenant seed is required.
-- All mutations are owned by the authorized Worker write layer (no new triggers).

CREATE TABLE tenant_hostnames (
  hostname TEXT PRIMARY KEY NOT NULL COLLATE NOCASE
    CHECK (length(hostname) BETWEEN 1 AND 253
      AND hostname = lower(hostname) COLLATE BINARY
      AND hostname NOT GLOB '*[^a-z0-9.-]*'
      AND hostname NOT LIKE '.%' AND hostname NOT LIKE '%.'
      AND hostname NOT LIKE '%..%'
      AND hostname NOT LIKE '-%' AND hostname NOT LIKE '%-'
      AND hostname NOT LIKE '%.-%' AND hostname NOT LIKE '%-.%'),
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_tenant_hostnames_tenant ON tenant_hostnames(tenant_id);

-- One stable identity for the system default and at most one custom identity per tenant.
-- Draft/published state is represented by independent pointers to immutable snapshots.
CREATE TABLE custom_themes (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
  tenant_id TEXT REFERENCES tenants(id) ON DELETE RESTRICT,
  theme_key TEXT NOT NULL CHECK (length(trim(theme_key)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  draft_version INTEGER CHECK (draft_version IS NULL OR (typeof(draft_version)='integer' AND draft_version > 0)),
  published_version INTEGER CHECK (published_version IS NULL OR (typeof(published_version)='integer' AND published_version > 0)),
  published_at TEXT,
  created_by TEXT NOT NULL CHECK (length(trim(created_by)) > 0),
  updated_by TEXT NOT NULL CHECK (length(trim(updated_by)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((tenant_id IS NULL AND theme_key='default') OR
         (tenant_id IS NOT NULL AND theme_key<>'default')),
  CHECK ((published_version IS NULL AND published_at IS NULL) OR
         (published_version IS NOT NULL AND published_at IS NOT NULL AND datetime(published_at) IS NOT NULL)),
  CHECK (draft_version IS NULL OR published_version IS NULL OR draft_version > published_version),
  FOREIGN KEY (id,draft_version) REFERENCES custom_theme_revisions(theme_id,version) ON DELETE RESTRICT,
  FOREIGN KEY (id,published_version) REFERENCES custom_theme_revisions(theme_id,version) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_custom_themes_one_per_tenant
  ON custom_themes(tenant_id) WHERE tenant_id IS NOT NULL;
CREATE UNIQUE INDEX idx_custom_themes_one_default
  ON custom_themes(theme_key) WHERE tenant_id IS NULL;

-- Tenant ownership is derived from the stable parent; no separately writable tenant_id.
-- Append snapshots for saves and rollbacks; publish advances the pointer atomically.
-- The Worker must use compare-and-swap, validate allowed CSS keys/values and dimensions,
-- forbid revision updates/deletes, and append the existing audit_logs record in its batch.
CREATE TABLE custom_theme_revisions (
  theme_id TEXT NOT NULL REFERENCES custom_themes(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (typeof(version)='integer' AND version > 0),
  light_tokens_json TEXT NOT NULL CHECK (json_valid(light_tokens_json) AND json_type(light_tokens_json)='object'),
  dark_tokens_json TEXT NOT NULL CHECK (json_valid(dark_tokens_json) AND json_type(dark_tokens_json)='object'),
  dimensions_json TEXT NOT NULL CHECK (json_valid(dimensions_json) AND json_type(dimensions_json)='object'),
  actor TEXT NOT NULL CHECK (length(trim(actor)) > 0),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (theme_id,version)
);

-- Existing tenants inherit the platform default if no custom published revision exists.
-- A draft-only custom theme never affects the public stylesheet.
CREATE VIEW effective_custom_themes AS
SELECT t.id AS tenant_id, c.id AS theme_id, c.name, c.theme_key,
       c.tenant_id AS theme_tenant_id, r.version, r.light_tokens_json,
       r.dark_tokens_json, r.dimensions_json, c.published_at
FROM tenants t
JOIN custom_themes c ON c.id = COALESCE(
  (SELECT ct.id FROM custom_themes ct WHERE ct.tenant_id=t.id AND ct.published_version IS NOT NULL),
  (SELECT dt.id FROM custom_themes dt WHERE dt.tenant_id IS NULL AND dt.theme_key='default' AND dt.published_version IS NOT NULL)
)
JOIN custom_theme_revisions r ON r.theme_id=c.id AND r.version=c.published_version;

-- Preserve the supplied baseline light, dark and dimension token values.
INSERT INTO custom_themes (id,tenant_id,theme_key,name,created_by,updated_by)
VALUES ('theme_default',NULL,'default','Standard Theme','system','system');

INSERT INTO custom_theme_revisions (theme_id,version,light_tokens_json,dark_tokens_json,dimensions_json,actor,note)
VALUES ('theme_default',1,
  json('{
    "--background": "oklch(0.8611 0.0101 87.4781)",
    "--foreground": "oklch(0.3569 0.0491 155.2226)",
    "--card": "oklch(0.9460 0.0041 91.4475)",
    "--card-foreground": "oklch(0.3569 0.0491 155.2226)",
    "--popover": "oklch(0.9584 0.0029 84.5591)",
    "--popover-foreground": "oklch(0.3569 0.0491 155.2226)",
    "--primary": "oklch(0.3569 0.0491 155.2226)",
    "--primary-foreground": "oklch(0.9311 0.0112 89.7258)",
    "--secondary": "oklch(0.3351 0.0102 139.4366)",
    "--secondary-foreground": "oklch(0.9311 0.0112 89.7258)",
    "--muted": "oklch(0.8611 0.0101 87.4781)",
    "--muted-foreground": "oklch(0.4638 0.0396 156.4351)",
    "--accent": "oklch(0.6974 0.0223 156.5999)",
    "--accent-foreground": "oklch(0.9311 0.0112 89.7258)",
    "--destructive": "oklch(0.3513 0.0409 33.0150)",
    "--destructive-foreground": "oklch(0.9851 0 0)",
    "--border": "oklch(0.3569 0.0491 155.2226)",
    "--input": "oklch(0.9584 0.0029 84.5591)",
    "--ring": "oklch(0.9859 0.0011 17.1780)",
    "--chart-1": "oklch(0.8978 0.1586 95.7864)",
    "--chart-2": "oklch(0.8063 0.0853 19.9987)",
    "--chart-3": "oklch(0.6111 0.1696 30.0440)",
    "--chart-4": "oklch(0.4917 0.0748 217.8240)",
    "--chart-5": "oklch(0.3513 0.0409 33.0150)",
    "--sidebar": "oklch(0.8893 0.0075 80.7199)",
    "--sidebar-foreground": "oklch(0.3569 0.0491 155.2226)",
    "--sidebar-primary": "oklch(0.3569 0.0491 155.2226)",
    "--sidebar-primary-foreground": "oklch(0.9311 0.0112 89.7258)",
    "--sidebar-accent": "oklch(0.9163 0.0058 84.5672)",
    "--sidebar-accent-foreground": "oklch(0.3569 0.0491 155.2226)",
    "--sidebar-border": "oklch(0.3569 0.0491 155.2226)",
    "--sidebar-ring": "oklch(0.9726 0.0026 106.4485)",
    "--font-display": "Uchen, ui-serif, serif",
    "--font-sans": "Uchen, ui-serif, serif",
    "--font-serif": "JetBrains Mono, ui-monospace, monospace",
    "--font-mono": "JetBrains Mono, monospace",
    "--tracking-normal": "0.02em",
    "--radius": "0rem",
    "--spacing": "0.25rem",
    "--shadow-x": "0px",
    "--shadow-y": "1px",
    "--shadow-blur": "0px",
    "--shadow-spread": "1px",
    "--shadow-opacity": "0.1",
    "--shadow-color": "#000000",
    "--shadow-2xs": "0px 1px 0px 1px hsl(0 0% 0% / 0.05)",
    "--shadow-xs": "0px 1px 0px 1px hsl(0 0% 0% / 0.05)",
    "--shadow-sm": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 1px 2px 0px hsl(0 0% 0% / 0.10)",
    "--shadow": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 1px 2px 0px hsl(0 0% 0% / 0.10)",
    "--shadow-md": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 2px 4px 0px hsl(0 0% 0% / 0.10)",
    "--shadow-lg": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 4px 6px 0px hsl(0 0% 0% / 0.10)",
    "--shadow-xl": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 8px 10px 0px hsl(0 0% 0% / 0.10)",
    "--shadow-2xl": "0px 1px 0px 1px hsl(0 0% 0% / 0.25)"
  }'),
  json('{
    "--background": "oklch(0.1856 0.0158 157.0563)",
    "--foreground": "oklch(0.9046 0.0116 84.5801)",
    "--card": "oklch(0.5084 0.0077 159.8806)",
    "--card-foreground": "oklch(0.9046 0.0116 84.5801)",
    "--popover": "oklch(0.2439 0.0194 154.2441)",
    "--popover-foreground": "oklch(0.9046 0.0116 84.5801)",
    "--primary": "oklch(0.6974 0.0223 156.5999)",
    "--primary-foreground": "oklch(0.1856 0.0158 157.0563)",
    "--secondary": "oklch(0.2938 0.0190 148.1762)",
    "--secondary-foreground": "oklch(0.9046 0.0116 84.5801)",
    "--muted": "oklch(0.2589 0.0147 157.7789)",
    "--muted-foreground": "oklch(0.8213 0.0035 145.5433)",
    "--accent": "oklch(0.3202 0.0326 156.3369)",
    "--accent-foreground": "oklch(0.9198 0.0116 84.5797)",
    "--destructive": "oklch(0.5598 0.1098 33.0129)",
    "--destructive-foreground": "oklch(0.9610 0.0083 91.4834)",
    "--border": "oklch(0.4202 0.0348 155.4452)",
    "--input": "oklch(0.2439 0.0194 154.2441)",
    "--ring": "oklch(0.6974 0.0223 156.5999)",
    "--chart-1": "oklch(0.8391 0.1444 95.5135)",
    "--chart-2": "oklch(0.7602 0.0942 20.2998)",
    "--chart-3": "oklch(0.6604 0.1548 30.3349)",
    "--chart-4": "oklch(0.6211 0.0849 217.2652)",
    "--chart-5": "oklch(0.5396 0.0794 33.3608)",
    "--sidebar": "oklch(0.3326 0.0118 160.7044)",
    "--sidebar-foreground": "oklch(0.9046 0.0116 84.5801)",
    "--sidebar-primary": "oklch(0.6974 0.0223 156.5999)",
    "--sidebar-primary-foreground": "oklch(0.1856 0.0158 157.0563)",
    "--sidebar-accent": "oklch(0.2594 0.0214 153.1814)",
    "--sidebar-accent-foreground": "oklch(0.9046 0.0116 84.5801)",
    "--sidebar-border": "oklch(0.3603 0.0300 153.9430)",
    "--sidebar-ring": "oklch(0.6974 0.0223 156.5999)",
    "--font-display": "Uchen, ui-serif, serif",
    "--font-sans": "Uchen, ui-serif, serif",
    "--font-serif": "JetBrains Mono, ui-monospace, monospace",
    "--font-mono": "JetBrains Mono, monospace",
    "--radius": "0rem",
    "--shadow-x": "0px",
    "--shadow-y": "2px",
    "--shadow-blur": "0px",
    "--shadow-spread": "1px",
    "--shadow-opacity": "0.45",
    "--shadow-color": "#000000",
    "--shadow-2xs": "0px 2px 0px 1px hsl(0 0% 0% / 0.23)",
    "--shadow-xs": "0px 2px 0px 1px hsl(0 0% 0% / 0.23)",
    "--shadow-sm": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 1px 2px 0px hsl(0 0% 0% / 0.45)",
    "--shadow": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 1px 2px 0px hsl(0 0% 0% / 0.45)",
    "--shadow-md": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 2px 4px 0px hsl(0 0% 0% / 0.45)",
    "--shadow-lg": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 4px 6px 0px hsl(0 0% 0% / 0.45)",
    "--shadow-xl": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 8px 10px 0px hsl(0 0% 0% / 0.45)",
    "--shadow-2xl": "0px 2px 0px 1px hsl(0 0% 0% / 1.13)"
  }'),
  json('{
    "height": "10",
    "controlPy": "2",
    "listHover": "2",
    "padding": "9",
    "cardRadius": "default",
    "cardRadiusMultiplier": "1",
    "border": "1px",
    "buttonPadding": "4",
    "buttonRadius": "default",
    "buttonBorder": "1px",
    "inputPadding": "3",
    "inputRadius": "default",
    "inputBorder": "1px"
  }'),
  'system','Initial standard theme');

UPDATE custom_themes SET published_version=1, published_at=datetime('now')
WHERE id='theme_default';

-- Register the existing, verified admin deployment hostname only when its tenant exists.
-- Subsequent domains are provisioned by System Configuration after hostname verification.
INSERT INTO tenant_hostnames (hostname,tenant_id)
SELECT 'be-admin.urbancowboy.revrebel.io',id FROM tenants WHERE slug='urban-cowboy';

-- The active schema catalog is tenant-scoped. Register the new tables for existing tenants.
-- The onboarding/catalog service must register equivalent definitions for future tenants.

INSERT INTO schema_tables(tenant_id,table_name,display_name,description)
SELECT id,'tenant_hostnames','Tenant Hostnames','Verified hostname to tenant routing mappings.' FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'tenant_hostnames','hostname','Hostname',10 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'tenant_hostnames','tenant_id','Tenant',20 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'tenant_hostnames','created_at','Created At',30 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'tenant_hostnames','updated_at','Updated At',40 FROM tenants;

INSERT INTO schema_tables(tenant_id,table_name,display_name,description)
SELECT id,'custom_themes','Custom Themes','System-managed theme identities and current revision pointers.' FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','id','Theme ID',10 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','tenant_id','Tenant (null for default)',20 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','theme_key','Theme Key',30 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','name','Theme Name',40 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','draft_version','Draft Version',50 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','published_version','Published Version',60 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','published_at','Published At',70 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','created_by','Created By',80 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','updated_by','Updated By',90 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','created_at','Created At',100 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_themes','updated_at','Updated At',110 FROM tenants;

INSERT INTO schema_tables(tenant_id,table_name,display_name,description)
SELECT id,'custom_theme_revisions','Custom Theme Revisions','Versioned theme snapshots used for drafts, publication and rollback.' FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','theme_id','Theme ID',10 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','version','Version',20 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','light_tokens_json','Light Tokens',30 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','dark_tokens_json','Dark Tokens',40 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','dimensions_json','Dimensions',50 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','actor','Actor',60 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','note','Note',70 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'custom_theme_revisions','created_at','Created At',80 FROM tenants;
