export interface Env {
  ASSETS?: Fetcher;
  DB?: D1Database;
  EVENT_IMAGES?: R2Bucket;
  CALENDAR_CACHE?: KVNamespace;
  MEWS_BASE_URL?: string;
  MEWS_APP_BASE_URL?: string;
  MEWS_CLIENT?: string;
  MEWS_HOTEL_ID?: string;
  MEWS_CONFIG_ID?: string;
  MEWS_ADULT_AGE_CATEGORY_ID?: string;
  MEWS_CHILD_AGE_CATEGORY_ID?: string;
  WEBHOOK_EVENTS?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  TENANT_ID?: string;
}

export type WorkerEnv = {
  Bindings: Env;
};
