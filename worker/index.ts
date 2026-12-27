import { systemAdminRoute } from "./system-admin.ts";
import { listAuthorizedProperties, listAdminReferences } from "./property-access.ts";
import { inviteUser, listAccessAudit, listUsers, replaceUserLocations, updateUser } from "./user-admin.ts";
import { getDataSyncStatus, listAuditLogs, triggerMewsReferenceSync } from "./audit-sync.ts";
import { syncCdnImages } from "./cdn-image-sync.ts";
import { countryToGeoRegion, filterAvailabilityByGeoTargeting } from "./rate-geo.ts";
import { getPropertyEditorRecord } from "./property-editor.ts";
// Worker entrypoint (modèle Workers + Static Assets).
//
//  • Les requêtes /api/mews/*  → routées vers les handlers Mews (proxy serveur :
//    le Client & les IDs établissement restent ici, jamais dans le front).
//  • Tout le reste            → servi par le binding ASSETS (front buildé dans dist/),
//    avec fallback SPA (not_found_handling = "single-page-application") pour les
//    routes client comme /confirmation.
//
// Déployé via `wrangler deploy` (compatible Cloudflare Workers Builds / Git).

import type { Env } from "./mews/_lib";
import { onRequestGet as hotelGet, onRequestPost as hotelPost } from "./mews/hotel";
import { onRequestPost as availability } from "./mews/availability";
import { onRequestPost as calendar } from "./mews/calendar";
import { onRequestPost as pricing } from "./mews/pricing";
import { onRequestPost as reservationPrice } from "./mews/reservation-price";
import { onRequestPost as reservation } from "./mews/reservation";
import { onRequestPost as reservationStatus } from "./mews/reservation-status";
import { onRequestPost as paymentLink } from "./mews/payment-link";
import { onRequestPost as voucher } from "./mews/voucher";
import { onRequestPost as track } from "./mews/track";
import { onRequestGet as geo } from "./mews/geo";
import { onRequestGet as productsDebug } from "./mews/products-debug";
import { runScheduledCalendarRefresh } from "./mews/calendar-engine";
import { policyLanguageRead } from "./content-adapters.ts";
import { guestAppCopy, listAppCopy, saveAppCopyOverride } from "./app-copy.ts";
import { addOnsRead } from "./add-on-adapter.ts";
import { buildingsRead, locationsRead, roomTypeReviewsRead, studioConfigRead } from "./guest-content.ts";
import { onRequestGet as contentList } from "./d1-content";
import {
  parityGet,
  snapshotGet,
  snapshotsRefresh,
  snapshotsRollback,
} from "./content-routes.ts";
import {
  eventOccurrences,
  eventPreview,
  eventVenues,
  listAdminEvents,
  getAdminEvent,
  getEventImage,
  saveAdminEvent,
  deleteAdminEvent,
} from "./events.ts";
import {
  listAdminOutletTypes,
  listAdminOutlets,
  getAdminOutlet,
  saveAdminOutlet,
  deleteAdminOutlet,
  listAdminActivities,
  getAdminActivity,
  saveAdminActivity,
  deleteAdminActivity,
  saveActivityLocationAssignment,
} from "./outlets-admin.ts";
import { adminSiteSettingsRead, siteSettingsRead } from "./property-settings.ts";
import { listAppSettings, saveAppSetting } from "./app-settings.ts";
import { engineOptionFlagsResponse, listEngineOptions, rateCardsRouteDecision, rateCardsRuntimeState, saveEngineOption } from "./engine-options.ts";
import { createIcon, iconDuplicatePreview, listIcons, serveIcon, replaceIconSvg,
  createAmenityFeature, setFeatureIcon, setIconStatus, updateFeatureScope, updateIconScope } from "./icon-registry.ts";
import { dashboardPageRequest, isAdminPageRoute } from "./admin-pages.ts";
import {
  createEditorDraft,
  discardEditorItem,
  getEditorItem,
  updateEditorItemMetadata,
  listEditorItems,
  publishEditorItem,
  publishLocationBundle,
  rollbackEditorItem,
  saveEditorDraft,
  archiveEditorItem,
} from "./content-editor.ts";
import { eventsList, addOnsList, offersList, upgradesList } from "./d1-modules";
import { recoveryList } from "./d1-recovery";
import {
  captureGuestContactAndConsent,
  deleteBookingCart,
  deleteRecoveryCampaign,
  dispatchRecoveryDelivery,
  getBookingCart,
  getRecoveryCampaign,
  issueCartRecoveryToken,
  listBookingCarts,
  listEmailDeliveries,
  listRecoveryCampaigns,
  queueRecoveryDelivery,
  recordGuestConsentEvent,
  redeemRecoveryToken,
  revalidateBookingCart,
  revokeCartRecoveryToken,
  saveBookingCart,
  saveCartReservationLink,
  saveRecoveryCampaign,
} from "./booking-recovery.ts";
import { analyticsSummary } from "./d1-analytics";
import { listRoomGallery, listRooms } from "./room-media.ts";
import {
  createAdminMedia,
  getAdminMediaItem,
  linkAdminMediaAlias,
  listAdminMedia,
  replaceAdminMediaVersion,
  retireAdminMedia,
  setAdminMediaPlacement,
} from "./media-admin.ts";
import { uploadAdminMedia } from "./media-upload.ts";
import {
  getThemesLookups,
  listThemes,
  createTheme,
  updateTheme,
  deleteTheme,
  listColors,
  createColor,
  updateColor,
  listFonts,
  createFont,
  listFontPairs,
  createFontPair,
  uploadFont,
  getFontFile,
} from "./themes-admin.ts";

// COW-188 — Custom Theme API (NEW prefix /api/themes/..., distinct from /api/admin/themes/...)
import {
  listCustomThemes,
  createCustomTheme,
  getCustomTheme,
  patchCustomTheme,
  putCustomThemeDraft,
  deleteCustomThemeDraft,
  publishCustomTheme,
  revalidateThemeCss,
  listCustomThemeRevisions,
  rollbackCustomTheme,
} from "./theme-api.ts";

// COW-189 (M2) — public per-hostname theme stylesheet
import { getThemeCss } from "./theme-css.ts";
import {
  listAdminRates,
  getAdminRate,
  createAdminRate,
  updateAdminRate,
  deleteAdminRate,
  listAdminRateCards,
  getAdminRateCard,
  saveAdminRateCard,
  deleteAdminRateCard,
  getRateCardLookups,
  uploadRateCardArtwork,
  getRateCardArtworkFile,
  resolveGuestRateCards,
} from "./rate-cards-admin.ts";
import {
  getRoomLookups,
  listAdminRooms,
  getAdminRoomDetail,
  updateAdminRoomDetails,
  relinkAdminRoomMewsCategory,
  updateAdminRoomAmenities,
  updateAdminRoomPolicies,
  createAdminRoomReview,
  updateAdminRoomReview,
  deleteAdminRoomReview,
  updateAdminRoomMatching,
  createAdminPhysicalRoom,
  deleteAdminPhysicalRoom,
  addAdminRoomComponent,
  deleteAdminRoomComponent,
  updateAdminRoomPhotos,
  publishAdminRoom,
} from "./rooms-admin.ts";
import { getRoomAmenities, listAdminAmenities } from "./room-amenities.ts";
import {
  listAdminInstagramPosts,
  getAdminInstagramPost,
  saveAdminInstagramPost,
  deleteAdminInstagramPost,
  setAdminInstagramPostStatus,
  listGuestInstagramPosts,
} from "./instagram-admin.ts";
import {
  createAdminPolicy,
  createPolicyAssignment,
  deleteAdminPolicy,
  deletePolicyAssignment,
  getAdminPolicy,
  getPolicyLookups,
  getRateGeoTargeting,
  getTargetPolicyAssignments,
  listAdminPolicies,
  listPolicyAssignments,
  replaceTargetPolicyAssignments,
  setPolicyAvailability,
  updateAdminPolicy,
  updatePolicyAssignment,
  updateRateGeoTargeting,
} from "./policies-admin.ts";
import {
  applyHotspotReplacement,
  createRoomHotspot,
  deleteRoomHotspot,
  listRoomHotspots,
  planHotspotReplacement,
  publishRoomHotspots,
  rollbackRoomHotspots,
  updateRoomHotspot,
} from "./hotspot-admin.ts";

// Les handlers gardent la signature Pages ({ request, env, waitUntil }) — on les adapte ici.
// waitUntil permet de lancer les webhooks en tâche de fond sans bloquer la réponse.
type Ctx = { request: Request; env: Env; waitUntil: (p: Promise<unknown>) => void };
type Handler = (ctx: Ctx) => Response | Promise<Response>;
const h = (fn: unknown) => fn as Handler;

const ROUTES: Record<string, Partial<Record<string, Handler>>> = {
  hotel: { GET: h(hotelGet), POST: h(hotelPost) },
  availability: { POST: h(availability) },
  calendar: { POST: h(calendar) },
  pricing: { POST: h(pricing) },
  "reservation-price": { POST: h(reservationPrice) },
  reservation: { POST: h(reservation) },
  "reservation-status": { POST: h(reservationStatus) },
  "payment-link": { POST: h(paymentLink) },
  voucher: { POST: h(voucher) },
  track: { POST: h(track) },
  geo: { GET: h(geo) },
  "products-debug": { GET: h(productsDebug) },
  content: { GET: h(contentList) },
};

const json = (data: unknown, status: number = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function handleRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/admin/references") {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAdminReferences(request, env);
    }
    if (url.pathname === "/api/admin/property-scope") {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAuthorizedProperties(request, env);
    }
    if (/^\/api\/admin\/system-(users|roles|permissions|tenants)(?:\/|$)/.test(url.pathname)) return systemAdminRoute(request, env);
    // COW-163 — Users & Access administration. Specific paths before :id.
    if (url.pathname.match(/^\/api\/admin\/users\/audit\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAccessAudit(request, env);
    }
    const userLocationsRoute = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/locations\/?$/);
    if (userLocationsRoute) {
      let userId: string;
      try { userId = decodeURIComponent(userLocationsRoute[1]); }
      catch { return json({ error: "invalid_user_id" }, 400); }
      if (request.method !== "PUT") return json({ error: "not_found" }, 404);
      return replaceUserLocations(request, env, userId);
    }
    const userItemRoute = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/?$/);
    if (userItemRoute) {
      let userId: string;
      try { userId = decodeURIComponent(userItemRoute[1]); }
      catch { return json({ error: "invalid_user_id" }, 400); }
      if (request.method !== "PATCH") return json({ error: "not_found" }, 404);
      return updateUser(request, env, userId);
    }
    if (url.pathname.match(/^\/api\/admin\/users\/?$/)) {
      if (request.method === "GET") return listUsers(request, env);
      if (request.method === "POST") return inviteUser(request, env);
      return json({ error: "not_found" }, 404);
    }
    // COW-166 — Audit Log (read-only) and Data Sync (Mews reference sync status & authorized controls).
    if (url.pathname.match(/^\/api\/admin\/audit-logs\/?$/)) {
      return listAuditLogs(request, env);
    }
    if (url.pathname.match(/^\/api\/admin\/data-sync\/mews-references\/?$/)) {
      return triggerMewsReferenceSync(request, env);
    }
    if (url.pathname.match(/^\/api\/admin\/data-sync\/cdn-images\/?$/)) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      return syncCdnImages(request, env);
    }
    if (url.pathname.match(/^\/api\/admin\/data-sync\/?$/)) {
      if (request.method === "GET") return getDataSyncStatus(request, env);
      return json({ error: "not_found" }, 404);
    }
    const locationPublishBundle = url.pathname.match(/^\/api\/admin\/property-editor\/locations\/([^/]+)\/publish\/?$/);
    if (locationPublishBundle) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      let locationId: string;
      try { locationId = decodeURIComponent(locationPublishBundle[1]); }
      catch { return json({ error: "invalid_location_id" }, 400); }
      return publishLocationBundle({ request, env, waitUntil: (promise) => ctx.waitUntil(promise) }, locationId);
    }
    const propertyEditorRecord = url.pathname.match(/^\/api\/admin\/property-editor\/(locations|buildings)\/([^/]+)\/?$/);
    if (propertyEditorRecord) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      let entityId: string;
      try { entityId = decodeURIComponent(propertyEditorRecord[2]); }
      catch { return json({ error: "invalid_entity_id" }, 400); }
      return getPropertyEditorRecord(
        { request, env },
        propertyEditorRecord[1] as "locations" | "buildings",
        entityId,
      );
    }
    // COW-68: the React admin is a separate Vite entry (dashboard.html). Serve
    // it at both readable admin routes; guest routes keep the SPA fallback.
    if (isAdminPageRoute(url.pathname)) {
      return env.ASSETS.fetch(dashboardPageRequest(request));
    }
    if (url.pathname === "/api/studio/config") {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return studioConfigRead({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/policy-language\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return policyLanguageRead({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    // COW-159 Wordsmith: published guest copy and property/tenant overrides.
    if (url.pathname.match(/^\/api\/content\/app-copy\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return guestAppCopy({ request, env });
    }
    const appCopyItem = url.pathname.match(/^\/api\/admin\/app-copy\/([^/]+)\/?$/);
    if (appCopyItem) {
      if (request.method !== "PUT" && request.method !== "PATCH") return json({ error: "not_found" }, 404);
      let copyKey: string;
      try { copyKey = decodeURIComponent(appCopyItem[1]); }
      catch { return json({ error: "invalid_copy_key" }, 400); }
      return saveAppCopyOverride({ request, env }, copyKey);
    }
    if (url.pathname.match(/^\/api\/admin\/app-copy\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAppCopy({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/rate-cards\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return resolveGuestRateCards(env, request);
    }
    if (url.pathname.match(/^\/api\/content\/add-ons\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return addOnsRead({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/room-type-reviews\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return roomTypeReviewsRead({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/locations\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return locationsRead({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/buildings\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return buildingsRead({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/site-settings\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return siteSettingsRead({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    const publicIcon = url.pathname.match(/^\/api\/icons\/([0-9a-f-]+)\.svg$/i);
    if (publicIcon) {
      if (request.method !== "GET" && request.method !== "HEAD") return json({error:"not_found"},404);
      const icon = await serveIcon({request,env},publicIcon[1]);
      return request.method === "HEAD" ? new Response(null, {status: icon.status, headers: icon.headers}) : icon;
    }
    const replaceIcon = url.pathname.match(/^\/api\/admin\/icons\/([0-9a-f-]+)\/svg\/?$/i);
    if (replaceIcon) {
      if (request.method !== "PUT") return json({error:"not_found"},404);
      return replaceIconSvg({request,env},replaceIcon[1]);
    }
    const editIconScope = url.pathname.match(/^\/api\/admin\/icons\/([0-9a-f-]+)\/scope\/?$/i);
    if (editIconScope) {
      if (request.method !== "PATCH") return json({error:"not_found"},404);
      return updateIconScope({request,env},editIconScope[1]);
    }
    if (url.pathname.match(/^\/api\/admin\/amenities-features\/?$/)) {
      if (request.method === "GET") return listAdminAmenities({request,env,waitUntil: promise => ctx.waitUntil(promise)});
      if (request.method !== "POST") return json({error:"not_found"},404);
      return createAmenityFeature({request,env});
    }
    const editFeature = url.pathname.match(/^\/api\/admin\/amenities-features\/([^/]+)\/(scope|icon)\/?$/);
    if (editFeature) {
      if (request.method !== "PATCH") return json({error:"not_found"},404);
      return editFeature[2]==="scope" ? updateFeatureScope({request,env},editFeature[1])
        : setFeatureIcon({request,env},editFeature[1]);
    }
    if (url.pathname.match(/^\/api\/admin\/icons\/check\/?$/)) {
      if (request.method !== "POST") return json({error:"not_found"},404);
      return iconDuplicatePreview({request,env});
    }
    const editIconStatus = url.pathname.match(/^\/api\/admin\/icons\/([0-9a-f-]+)\/status\/?$/i);
    if (editIconStatus) {
      if (request.method !== "PATCH") return json({error:"not_found"},404);
      return setIconStatus({request,env},editIconStatus[1]);
    }
    if (url.pathname.match(/^\/api\/admin\/icons\/?$/)) {
      if (request.method === "GET") return listIcons({request,env});
      if (request.method === "POST") return createIcon({request,env});
      return json({error:"not_found"},404);
    }
    // COW-146 — read-only flag view for viewers and guest consumers (least privilege).
    if (url.pathname.match(/^\/api\/engine-options\/flags\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return engineOptionFlagsResponse(env, request);
    }
    // COW-146 — Engine Options: definition-driven typed overrides.
    if (url.pathname.match(/^\/api\/admin\/engine-options\/?$/)) {
      if (request.method === "GET") return listEngineOptions({ request, env });
      if (request.method === "PATCH") return saveEngineOption({ request, env });
      return json({ error: "not_found" }, 404);
    }
    // New Admin Portal registry; existing site-settings JSON stays live until cutover.
    const registryItem = url.pathname.match(/^\/api\/admin\/app-settings\/([^/]+)\/?$/);
    if (registryItem) {
      if (request.method !== "PATCH") return json({ error: "not_found" }, 404);
      return saveAppSetting({ request, env }, registryItem[1]);
    }
    if (url.pathname.match(/^\/api\/admin\/app-settings\/?$/)) {
      if (request.method === "GET") return listAppSettings({ request, env });
      if (request.method === "POST") return saveAppSetting({ request, env }, null);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/site-settings\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return adminSiteSettingsRead({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/items\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return contentList({ request, env });
    }
    // Editorial / publishing API. All role + tenant checks happen in the Worker.
    const editorAction = url.pathname.match(/^\/api\/content\/editor\/items\/([^/]+)\/(publish|rollback)\/?$/);
    if (editorAction) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      const editorCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      return editorAction[2] === "publish"
        ? publishEditorItem(editorCtx, editorAction[1])
        : rollbackEditorItem(editorCtx, editorAction[1]);
    }
    const editorDiscard = url.pathname.match(/^\/api\/content\/editor\/items\/([^/]+)\/discard\/?$/);
    if (editorDiscard) {
      if (request.method !== "DELETE") return json({ error: "not_found" }, 404);
      const editorCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      return discardEditorItem(editorCtx, editorDiscard[1]);
    }
    const editorArchive = url.pathname.match(/^\/api\/content\/editor\/items\/([^/]+)\/archive\/?$/);
    if (editorArchive) {
      if (request.method !== "PATCH") return json({ error: "not_found" }, 404);
      const editorCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      return archiveEditorItem(editorCtx, editorArchive[1]);
    }
    const editorMetadata = url.pathname.match(/^\/api\/content\/editor\/items\/([^/]+)\/metadata\/?$/);
    if (editorMetadata) {
      if (request.method !== "PATCH") return json({ error: "not_found" }, 404);
      return updateEditorItemMetadata({ request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) }, editorMetadata[1]);
    }
    const editorItem = url.pathname.match(/^\/api\/content\/editor\/items\/([^/]+)\/?$/);
    if (editorItem) {
      const editorCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      if (request.method === "GET") return getEditorItem(editorCtx, editorItem[1]);
      if (request.method === "PATCH") return saveEditorDraft(editorCtx, editorItem[1]);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/content\/editor\/items\/?$/)) {
      const editorCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      if (request.method === "GET") return listEditorItems(editorCtx);
      if (request.method === "POST") return createEditorDraft(editorCtx);
      return json({ error: "not_found" }, 404);
    }
    const adminCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
    // COW-186 Squarespace image upload (registered before the media item routes
    // so "upload" is never captured as a media id).
    if (url.pathname.match(/^\/api\/admin\/media\/upload\/?$/)) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      return uploadAdminMedia(adminCtx);
    }
    // COW-84 & COW-147 media catalog and lifecycle management.
    const mediaItemAction = url.pathname.match(/^\/api\/admin\/media\/([^/]+)\/(replace|placements|retire|aliases)\/?$/);
    if (mediaItemAction) {
      let mediaId: string;
      try { mediaId = decodeURIComponent(mediaItemAction[1]); }
      catch { return json({ error: "invalid_media_id" }, 400); }
      const action = mediaItemAction[2];
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      if (action === "replace") return replaceAdminMediaVersion(adminCtx, mediaId);
      if (action === "placements") return setAdminMediaPlacement(adminCtx, mediaId);
      if (action === "retire") return retireAdminMedia(adminCtx, mediaId);
      if (action === "aliases") return linkAdminMediaAlias(adminCtx, mediaId);
      return json({ error: "not_found" }, 404);
    }
    const mediaItem = url.pathname.match(/^\/api\/admin\/media\/([^/]+)\/?$/);
    if (mediaItem) {
      let mediaId: string;
      try { mediaId = decodeURIComponent(mediaItem[1]); }
      catch { return json({ error: "invalid_media_id" }, 400); }
      if (request.method === "GET") return getAdminMediaItem(adminCtx, mediaId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/media\/?$/)) {
      if (request.method === "GET") return listAdminMedia(adminCtx);
      if (request.method === "POST") return createAdminMedia(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    // COW-156 Themes and Typography admin API
    if (url.pathname.match(/^\/api\/admin\/themes\/lookups\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return getThemesLookups(adminCtx);
    }
    if (url.pathname.match(/^\/api\/admin\/themes\/fonts\/file\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return getFontFile(adminCtx);
    }
    if (url.pathname.match(/^\/api\/admin\/themes\/fonts\/upload\/?$/)) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      return uploadFont(adminCtx);
    }
    if (url.pathname.match(/^\/api\/admin\/themes\/fonts\/?$/)) {
      if (request.method === "GET") return listFonts(adminCtx);
      if (request.method === "POST") return createFont(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/themes\/font-pairs\/?$/)) {
      if (request.method === "GET") return listFontPairs(adminCtx);
      if (request.method === "POST") return createFontPair(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    const themeColorItem = url.pathname.match(/^\/api\/admin\/themes\/colors\/([^/]+)\/?$/);
    if (themeColorItem) {
      const code = decodeURIComponent(themeColorItem[1]);
      if (request.method === "PATCH" || request.method === "PUT") return updateColor(adminCtx, code);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/themes\/colors\/?$/)) {
      if (request.method === "GET") return listColors(adminCtx);
      if (request.method === "POST") return createColor(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    const themeItem = url.pathname.match(/^\/api\/admin\/themes\/([^/]+)\/?$/);
    if (themeItem) {
      const code = decodeURIComponent(themeItem[1]);
      if (request.method === "PATCH" || request.method === "PUT") return updateTheme(adminCtx, code);
      if (request.method === "DELETE") return deleteTheme(adminCtx, code);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/themes\/?$/)) {
      if (request.method === "GET") return listThemes(adminCtx);
      if (request.method === "POST") return createTheme(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    // COW-189 (M2) — public theme stylesheet, resolved from the trusted request hostname.
    if (url.pathname === "/api/theme.css") {
      if (request.method === "GET") return getThemeCss(adminCtx);
      return json({ error: "method_not_allowed" }, 405);
    }
    // COW-188 — Custom Theme API (NEW prefix /api/themes/..., distinct from /api/admin/themes/...)
    // Distinguish with regex: ^/api/themes(?:/|$)
    // Routes registered from most specific to least specific.
    const themeIdDraft = url.pathname.match(/^\/api\/themes\/([^/]+)\/draft\/?$/);
    if (themeIdDraft) {
      let id: string;
      try { id = decodeURIComponent(themeIdDraft[1]); }
      catch { return json({ error: "invalid_theme_id" }, 400); }
      if (request.method === "PUT") return putCustomThemeDraft(adminCtx, undefined, id);
      if (request.method === "DELETE") return deleteCustomThemeDraft(adminCtx, undefined, id);
      return json({ error: "method_not_allowed" }, 405);
    }
    const themeIdPublish = url.pathname.match(/^\/api\/themes\/([^/]+)\/publish\/?$/);
    if (themeIdPublish) {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let id: string;
      try { id = decodeURIComponent(themeIdPublish[1]); }
      catch { return json({ error: "invalid_theme_id" }, 400); }
      return publishCustomTheme(adminCtx, undefined, id);
    }
    const themeIdRevalidate = url.pathname.match(/^\/api\/themes\/([^/]+)\/revalidate\/?$/);
    if (themeIdRevalidate) {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let id: string;
      try { id = decodeURIComponent(themeIdRevalidate[1]); }
      catch { return json({ error: "invalid_theme_id" }, 400); }
      return revalidateThemeCss(adminCtx, undefined, id);
    }
    const themeIdRevisions = url.pathname.match(/^\/api\/themes\/([^/]+)\/revisions\/?$/);
    if (themeIdRevisions) {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      let id: string;
      try { id = decodeURIComponent(themeIdRevisions[1]); }
      catch { return json({ error: "invalid_theme_id" }, 400); }
      return listCustomThemeRevisions(adminCtx, undefined, id);
    }
    const themeIdRollback = url.pathname.match(/^\/api\/themes\/([^/]+)\/rollback\/?$/);
    if (themeIdRollback) {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let id: string;
      try { id = decodeURIComponent(themeIdRollback[1]); }
      catch { return json({ error: "invalid_theme_id" }, 400); }
      return rollbackCustomTheme(adminCtx, undefined, id);
    }
    const themeIdItem = url.pathname.match(/^\/api\/themes\/([^/]+)\/?$/);
    if (themeIdItem) {
      let id: string;
      try { id = decodeURIComponent(themeIdItem[1]); }
      catch { return json({ error: "invalid_theme_id" }, 400); }
      // GET — read theme detail
      if (request.method === "GET") return getCustomTheme(adminCtx, undefined, id);
      // PATCH — sys admin only, update name
      if (request.method === "PATCH") return patchCustomTheme(adminCtx, undefined, id);
      return json({ error: "method_not_allowed" }, 405);
    }
    const themeCollection = url.pathname.match(/^\/api\/themes\/?$/);
    if (themeCollection) {
      // GET — list themes (sys admin/support: all; tenant admin: only effective published)
      if (request.method === "GET") return listCustomThemes(adminCtx);
      // POST — sys admin only, create custom theme
      if (request.method === "POST") return createCustomTheme(adminCtx);
      return json({ error: "method_not_allowed" }, 405);
    }
    // COW-155 Rates and Rate Cards admin API
    if (url.pathname.match(/^\/api\/admin\/rate-cards\/lookups\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return getRateCardLookups(adminCtx);
    }
    const adminArtworkPost = url.pathname.match(/^\/api\/admin\/rate-cards\/artwork(?:\/upload|\/([^/]+))\/?$/);
    if (adminArtworkPost && request.method === "POST") {
      return uploadRateCardArtwork(adminCtx);
    }
    if (url.pathname.match(/^\/(?:api\/admin\/rate-cards\/artwork|assets\/rate-cards)\/.+$/)) {
      if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "not_found" }, 404);
      return getRateCardArtworkFile(adminCtx);
    }
    const adminRateCardItem = url.pathname.match(/^\/api\/admin\/rate-cards\/([^/]+)\/?$/);
    if (adminRateCardItem) {
      let rateId: string;
      try { rateId = decodeURIComponent(adminRateCardItem[1]); }
      catch { return json({ error: "invalid_rate_id" }, 400); }
      if (request.method === "GET") return getAdminRateCard(adminCtx, rateId);
      if (request.method === "PUT" || request.method === "POST" || request.method === "PATCH") {
        return saveAdminRateCard(adminCtx, rateId);
      }
      if (request.method === "DELETE") return deleteAdminRateCard(adminCtx, rateId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/rate-cards\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAdminRateCards(adminCtx);
    }
    const adminRateItem = url.pathname.match(/^\/api\/admin\/rates\/([^/]+)\/?$/);
    if (adminRateItem) {
      let rateId: string;
      try { rateId = decodeURIComponent(adminRateItem[1]); }
      catch { return json({ error: "invalid_rate_id" }, 400); }
      if (request.method === "GET") return getAdminRate(adminCtx, rateId);
      if (request.method === "PATCH" || request.method === "PUT") return updateAdminRate(adminCtx, rateId);
      if (request.method === "DELETE") return deleteAdminRate(adminCtx, rateId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/rates\/?$/)) {
      if (request.method === "GET") return listAdminRates(adminCtx);
      if (request.method === "POST") return createAdminRate(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    // COW-161 Outlets, Events & Local Insights admin API
    if (url.pathname.match(/^\/api\/admin\/outlet-types\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAdminOutletTypes(request, env);
    }
    const adminOutletItem = url.pathname.match(/^\/api\/admin\/outlets\/([^/]+)\/?$/);
    if (adminOutletItem) {
      let outletId: string;
      try { outletId = decodeURIComponent(adminOutletItem[1]); }
      catch { return json({ error: "invalid_outlet_id" }, 400); }
      if (request.method === "GET") return getAdminOutlet(request, env, outletId);
      if (request.method === "PUT" || request.method === "POST" || request.method === "PATCH") {
        return saveAdminOutlet(request, env, outletId);
      }
      if (request.method === "DELETE") return deleteAdminOutlet(request, env, outletId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/outlets\/?$/)) {
      if (request.method === "GET") return listAdminOutlets(request, env);
      if (request.method === "POST") return saveAdminOutlet(request, env);
      return json({ error: "not_found" }, 404);
    }
    const adminActivityLoc = url.pathname.match(/^\/api\/admin\/activities\/([^/]+)\/locations\/([^/]+)\/?$/);
    if (adminActivityLoc) {
      let activityId: string;
      let locationId: string;
      try {
        activityId = decodeURIComponent(adminActivityLoc[1]);
        locationId = decodeURIComponent(adminActivityLoc[2]);
      } catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "PUT" || request.method === "POST") {
        return saveActivityLocationAssignment(request, env, activityId, locationId);
      }
      return json({ error: "not_found" }, 404);
    }
    const adminActivityItem = url.pathname.match(/^\/api\/admin\/activities\/([^/]+)\/?$/);
    if (adminActivityItem) {
      let activityId: string;
      try { activityId = decodeURIComponent(adminActivityItem[1]); }
      catch { return json({ error: "invalid_activity_id" }, 400); }
      if (request.method === "GET") return getAdminActivity(request, env, activityId);
      if (request.method === "PUT" || request.method === "POST" || request.method === "PATCH") {
        return saveAdminActivity(request, env, activityId);
      }
      if (request.method === "DELETE") return deleteAdminActivity(request, env, activityId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/activities\/?$/)) {
      if (request.method === "GET") return listAdminActivities(request, env);
      if (request.method === "POST") return saveAdminActivity(request, env);
      return json({ error: "not_found" }, 404);
    }
    const eventImage = url.pathname.match(/^\/api\/event-images\/([^/]+)$/);
    if (eventImage) {
      if (request.method === "GET" || request.method === "HEAD") return getEventImage(request, env, eventImage[1]);
      return json({ error: "not_found" }, 404);
    }
    const adminEventItem = url.pathname.match(/^\/api\/admin\/events\/([^/]+)\/?$/);
    if (adminEventItem) {
      let eventId: string;
      try { eventId = decodeURIComponent(adminEventItem[1]); }
      catch { return json({ error: "invalid_event_id" }, 400); }
      if (request.method === "GET") return getAdminEvent(request, env, eventId);
      if (request.method === "PUT" || request.method === "POST" || request.method === "PATCH") {
        return saveAdminEvent(request, env, eventId);
      }
      if (request.method === "DELETE") return deleteAdminEvent(request, env, eventId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/events\/?$/)) {
      if (request.method === "GET") return listAdminEvents(request, env);
      if (request.method === "POST") return saveAdminEvent(request, env);
      return json({ error: "not_found" }, 404);
    }
    // COW-160 Curated property-scoped Instagram feed admin API
    const adminInstagramPostStatus = url.pathname.match(/^\/api\/admin\/instagram-posts\/([^/]+)\/status\/?$/);
    if (adminInstagramPostStatus) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      let postId: string;
      try { postId = decodeURIComponent(adminInstagramPostStatus[1]); }
      catch { return json({ error: "invalid_post_id" }, 400); }
      return setAdminInstagramPostStatus(request, env, postId);
    }
    const adminInstagramPostItem = url.pathname.match(/^\/api\/admin\/instagram-posts\/([^/]+)\/?$/);
    if (adminInstagramPostItem) {
      let postId: string;
      try { postId = decodeURIComponent(adminInstagramPostItem[1]); }
      catch { return json({ error: "invalid_post_id" }, 400); }
      if (request.method === "GET") return getAdminInstagramPost(request, env, postId);
      if (request.method === "PUT" || request.method === "POST" || request.method === "PATCH") {
        return saveAdminInstagramPost(request, env, postId);
      }
      if (request.method === "DELETE") return deleteAdminInstagramPost(request, env, postId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/instagram-posts\/?$/)) {
      if (request.method === "GET") return listAdminInstagramPosts(request, env);
      if (request.method === "POST") return saveAdminInstagramPost(request, env);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/content\/instagram-posts\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listGuestInstagramPosts(request, env);
    }
    // COW-73 amenity admin reads (writes use the admin-only content editor above).
    if (url.pathname.match(/^\/api\/admin\/amenities\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return listAdminAmenities(adminCtx);
    }
    if (url.pathname.match(/^\/api\/admin\/room-lookups\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return getRoomLookups(adminCtx);
    }
    const roomAmenities = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/amenities\/?$/);
    if (roomAmenities) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomAmenities[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "GET") return getRoomAmenities(adminCtx, roomId);
      if (request.method === "PUT") return updateAdminRoomAmenities(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    const roomPolicies = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/policies\/?$/);
    if (roomPolicies) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomPolicies[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "PUT") return updateAdminRoomPolicies(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    const roomPublish = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/publish\/?$/);
    if (roomPublish) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomPublish[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "POST") return publishAdminRoom(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    const roomMatching = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/matching\/?$/);
    if (roomMatching) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomMatching[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "PUT") return updateAdminRoomMatching(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    const roomReviewItem = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/reviews\/([^/]+)\/?$/);
    if (roomReviewItem) {
      let roomId: string;
      let reviewId: string;
      try {
        roomId = decodeURIComponent(roomReviewItem[1]);
        reviewId = decodeURIComponent(roomReviewItem[2]);
      } catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId || !reviewId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "PATCH") return updateAdminRoomReview(adminCtx, roomId, reviewId);
      if (request.method === "DELETE") return deleteAdminRoomReview(adminCtx, roomId, reviewId);
      return json({ error: "not_found" }, 404);
    }
    const roomReviews = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/reviews\/?$/);
    if (roomReviews) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomReviews[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "POST") return createAdminRoomReview(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    const roomPhysicalItem = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/physical-rooms\/([^/]+)\/?$/);
    if (roomPhysicalItem) {
      let roomId: string;
      let unitId: string;
      try {
        roomId = decodeURIComponent(roomPhysicalItem[1]);
        unitId = decodeURIComponent(roomPhysicalItem[2]);
      } catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId || !unitId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "DELETE") return deleteAdminPhysicalRoom(adminCtx, roomId, unitId);
      return json({ error: "not_found" }, 404);
    }
    const roomPhysicalRooms = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/physical-rooms\/?$/);
    if (roomPhysicalRooms) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomPhysicalRooms[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "POST") return createAdminPhysicalRoom(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    const roomComponentItem = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/components\/([^/]+)\/([^/]+)\/?$/);
    if (roomComponentItem) {
      let roomId: string;
      let parentId: string;
      let compId: string;
      try {
        roomId = decodeURIComponent(roomComponentItem[1]);
        parentId = decodeURIComponent(roomComponentItem[2]);
        compId = decodeURIComponent(roomComponentItem[3]);
      } catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId || !parentId || !compId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "DELETE") return deleteAdminRoomComponent(adminCtx, roomId, parentId, compId);
      return json({ error: "not_found" }, 404);
    }
    const roomComponents = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/components\/?$/);
    if (roomComponents) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomComponents[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "POST") return addAdminRoomComponent(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/rooms\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      if (url.searchParams.get("detailed") === "true" || url.searchParams.get("full") === "true") {
        return listAdminRooms(adminCtx);
      }
      return listRooms(adminCtx);
    }
    const roomPhotos = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/photos\/?$/);
    if (roomPhotos) {
      let roomId: string;
      try {
        roomId = decodeURIComponent(roomPhotos[1]);
      } catch {
        return json({ error: "invalid_room_id" }, 400);
      }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "GET") return listRoomGallery(adminCtx, roomId);
      if (request.method === "PUT") return updateAdminRoomPhotos(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    // COW-84 hotspot admin: specific actions before the mapping-id route.
    const hotspotAction = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/hotspots\/(publish|rollback|plan|apply)\/?$/);
    if (hotspotAction) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      let roomId: string;
      try { roomId = decodeURIComponent(hotspotAction[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      const action = hotspotAction[2];
      if (action === "publish") return publishRoomHotspots(adminCtx, roomId);
      if (action === "rollback") return rollbackRoomHotspots(adminCtx, roomId);
      return action === "plan"
        ? planHotspotReplacement(adminCtx, roomId)
        : applyHotspotReplacement(adminCtx, roomId);
    }
    const hotspotMapping = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/hotspots\/([^/]+)\/?$/);
    if (hotspotMapping) {
      if (request.method !== "PATCH" && request.method !== "DELETE") {
        return json({ error: "not_found" }, 404);
      }
      const wantsDelete = request.method === "DELETE";
      let roomId: string;
      let mappingId: string;
      try {
        roomId = decodeURIComponent(hotspotMapping[1]);
        mappingId = decodeURIComponent(hotspotMapping[2]);
      } catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId || !mappingId) return json({ error: "invalid_room_id" }, 400);
      return wantsDelete
        ? deleteRoomHotspot(adminCtx, roomId, mappingId)
        : updateRoomHotspot(adminCtx, roomId, mappingId);
    }
    const roomHotspots = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/hotspots\/?$/);
    if (roomHotspots) {
      if (request.method !== "GET" && request.method !== "POST") {
        return json({ error: "not_found" }, 404);
      }
      const wantsCreate = request.method === "POST";
      let roomId: string;
      try { roomId = decodeURIComponent(roomHotspots[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      return wantsCreate
        ? createRoomHotspot(adminCtx, roomId)
        : listRoomHotspots(adminCtx, roomId);
    }
    const roomMewsCategory = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/mews-category\/?$/);
    if (roomMewsCategory) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomMewsCategory[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "POST") return relinkAdminRoomMewsCategory(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }

    const roomDetail = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/?$/);
    if (roomDetail) {
      let roomId: string;
      try { roomId = decodeURIComponent(roomDetail[1]); }
      catch { return json({ error: "invalid_room_id" }, 400); }
      if (!roomId) return json({ error: "invalid_room_id" }, 400);
      if (request.method === "GET") return getAdminRoomDetail(adminCtx, roomId);
      if (request.method === "PATCH") return updateAdminRoomDetails(adminCtx, roomId);
      return json({ error: "not_found" }, 404);
    }
    // COW-157 policy definitions, availability, assignments and rate geo targeting.
    if (url.pathname.match(/^\/api\/admin\/policies\/lookups\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return getPolicyLookups(adminCtx);
    }
    const policyAssignmentItem = url.pathname.match(/^\/api\/admin\/policies\/([^/]+)\/assignments\/([^/]+)\/?$/);
    if (policyAssignmentItem) {
      let policyId: string;
      let assignmentId: string;
      try {
        policyId = decodeURIComponent(policyAssignmentItem[1]);
        assignmentId = decodeURIComponent(policyAssignmentItem[2]);
      } catch { return json({ error: "invalid_id" }, 400); }
      if (!policyId || !assignmentId) return json({ error: "invalid_id" }, 400);
      if (request.method === "PATCH") return updatePolicyAssignment(adminCtx, policyId, assignmentId);
      if (request.method === "DELETE") return deletePolicyAssignment(adminCtx, policyId, assignmentId);
      return json({ error: "not_found" }, 404);
    }
    const policyAssignments = url.pathname.match(/^\/api\/admin\/policies\/([^/]+)\/assignments\/?$/);
    if (policyAssignments) {
      let policyId: string;
      try { policyId = decodeURIComponent(policyAssignments[1]); }
      catch { return json({ error: "invalid_policy_id" }, 400); }
      if (!policyId) return json({ error: "invalid_policy_id" }, 400);
      if (request.method === "GET") return listPolicyAssignments(adminCtx, policyId);
      if (request.method === "POST") return createPolicyAssignment(adminCtx, policyId);
      return json({ error: "not_found" }, 404);
    }
    const policyAvailability = url.pathname.match(/^\/api\/admin\/policies\/([^/]+)\/availability\/?$/);
    if (policyAvailability) {
      let policyId: string;
      try { policyId = decodeURIComponent(policyAvailability[1]); }
      catch { return json({ error: "invalid_policy_id" }, 400); }
      if (!policyId) return json({ error: "invalid_policy_id" }, 400);
      if (request.method === "PUT") return setPolicyAvailability(adminCtx, policyId);
      return json({ error: "not_found" }, 404);
    }
    const policyItem = url.pathname.match(/^\/api\/admin\/policies\/([^/]+)\/?$/);
    if (policyItem) {
      let policyId: string;
      try { policyId = decodeURIComponent(policyItem[1]); }
      catch { return json({ error: "invalid_policy_id" }, 400); }
      if (!policyId) return json({ error: "invalid_policy_id" }, 400);
      if (request.method === "GET") return getAdminPolicy(adminCtx, policyId);
      if (request.method === "PATCH" || request.method === "PUT") return updateAdminPolicy(adminCtx, policyId);
      if (request.method === "DELETE") return deleteAdminPolicy(adminCtx, policyId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/policies\/?$/)) {
      if (request.method === "GET") return listAdminPolicies(adminCtx);
      if (request.method === "POST") return createAdminPolicy(adminCtx);
      return json({ error: "not_found" }, 404);
    }
    const targetAssignments = url.pathname.match(/^\/api\/admin\/policy-targets\/([^/]+)\/([^/]+)\/assignments\/?$/);
    if (targetAssignments) {
      let targetId: string;
      try { targetId = decodeURIComponent(targetAssignments[2]); }
      catch { return json({ error: "invalid_target_id" }, 400); }
      if (!targetId) return json({ error: "invalid_target_id" }, 400);
      if (request.method === "GET") return getTargetPolicyAssignments(adminCtx, targetAssignments[1], targetId);
      if (request.method === "PUT") return replaceTargetPolicyAssignments(adminCtx, targetAssignments[1], targetId);
      return json({ error: "not_found" }, 404);
    }
    const rateGeoTargeting = url.pathname.match(/^\/api\/admin\/rates\/([^/]+)\/geo-targeting\/?$/);
    if (rateGeoTargeting) {
      let rateId: string;
      try { rateId = decodeURIComponent(rateGeoTargeting[1]); }
      catch { return json({ error: "invalid_rate_id" }, 400); }
      if (!rateId) return json({ error: "invalid_rate_id" }, 400);
      if (request.method === "GET") return getRateGeoTargeting(adminCtx, rateId);
      if (request.method === "PUT") return updateRateGeoTargeting(adminCtx, rateId);
      return json({ error: "not_found" }, 404);
    }
    // Specific paths first: /snapshots/rollback must not be read as a collection.
    if (url.pathname.match(/^\/api\/content\/snapshots\/rollback\/?$/)) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      return snapshotsRollback({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/snapshots\/?$/)) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      return snapshotsRefresh({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    const snapshotMatch = url.pathname.match(/^\/api\/content\/snapshots\/([a-zA-Z0-9_]+)\/?$/);
    if (snapshotMatch) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return snapshotGet({ request, env, waitUntil: (p) => ctx.waitUntil(p) }, snapshotMatch[1]);
    }
    if (url.pathname.match(/^\/api\/content\/parity\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return parityGet({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/events\/venues\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return eventVenues({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/events\/preview\/?$/)) {
      if (request.method !== "POST") return json({ error: "not_found" }, 404);
      return eventPreview({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/events\/occurrences\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return eventOccurrences({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (url.pathname.match(/^\/api\/content\/events\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return eventsList({ request, env });
    }
    if (url.pathname.match(/^\/api\/d1\/add-ons\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return addOnsList({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/offers\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return offersList({ request, env });
    }
    if (url.pathname.match(/^\/api\/content\/upgrades\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return upgradesList({ request, env });
    }
    if (url.pathname.match(/^\/api\/recovery\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return recoveryList({ request, env });
    }
    if (url.pathname.match(/^\/api\/admin\/recovery\/campaigns\/?$/)) {
      if (request.method === "GET") return listRecoveryCampaigns(request, env);
      if (request.method === "POST") return saveRecoveryCampaign(request, env);
      return json({ error: "not_found" }, 404);
    }
    const recoveryCampaignMatch = url.pathname.match(/^\/api\/admin\/recovery\/campaigns\/([^/]+)\/?$/);
    if (recoveryCampaignMatch) {
      let campaignId: string;
      try { campaignId = decodeURIComponent(recoveryCampaignMatch[1]); }
      catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "GET") return getRecoveryCampaign(request, env, campaignId);
      if (request.method === "PUT" || request.method === "PATCH") return saveRecoveryCampaign(request, env, campaignId);
      if (request.method === "DELETE") return deleteRecoveryCampaign(request, env, campaignId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/recovery\/carts\/?$/)) {
      if (request.method === "GET") return listBookingCarts(request, env);
      if (request.method === "POST") return saveBookingCart(request, env);
      return json({ error: "not_found" }, 404);
    }
    const cartTokenRevokeMatch = url.pathname.match(/^\/api\/admin\/recovery\/carts\/([^/]+)\/tokens\/([^/]+)\/?$/);
    if (cartTokenRevokeMatch) {
      let cartId: string;
      let tokenId: string;
      try {
        cartId = decodeURIComponent(cartTokenRevokeMatch[1]);
        tokenId = decodeURIComponent(cartTokenRevokeMatch[2]);
      } catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "DELETE") return revokeCartRecoveryToken(request, env, cartId, tokenId);
      return json({ error: "not_found" }, 404);
    }
    const cartTokensMatch = url.pathname.match(/^\/api\/admin\/recovery\/carts\/([^/]+)\/tokens\/?$/);
    if (cartTokensMatch) {
      let cartId: string;
      try { cartId = decodeURIComponent(cartTokensMatch[1]); }
      catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "POST") return issueCartRecoveryToken(request, env, cartId);
      return json({ error: "not_found" }, 404);
    }
    const cartReservationLinkMatch = url.pathname.match(/^\/api\/admin\/recovery\/carts\/([^/]+)\/reservation-link\/?$/);
    if (cartReservationLinkMatch) {
      let cartId: string;
      try { cartId = decodeURIComponent(cartReservationLinkMatch[1]); }
      catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "POST" || request.method === "PUT") return saveCartReservationLink(request, env, cartId);
      return json({ error: "not_found" }, 404);
    }
    const cartRevalidateMatch = url.pathname.match(/^\/api\/admin\/recovery\/carts\/([^/]+)\/revalidate\/?$/);
    if (cartRevalidateMatch) {
      let cartId: string;
      try { cartId = decodeURIComponent(cartRevalidateMatch[1]); }
      catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "POST") return revalidateBookingCart(request, env, cartId);
      return json({ error: "not_found" }, 404);
    }
    const cartItemMatch = url.pathname.match(/^\/api\/admin\/recovery\/carts\/([^/]+)\/?$/);
    if (cartItemMatch) {
      let cartId: string;
      try { cartId = decodeURIComponent(cartItemMatch[1]); }
      catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "GET") return getBookingCart(request, env, cartId);
      if (request.method === "PUT" || request.method === "PATCH") return saveBookingCart(request, env, cartId);
      if (request.method === "DELETE") return deleteBookingCart(request, env, cartId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/recovery\/contacts\/?$/)) {
      if (request.method === "POST") return captureGuestContactAndConsent(request, env);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/recovery\/consent\/?$/)) {
      if (request.method === "POST") return recordGuestConsentEvent(request, env);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/recovery\/deliveries\/?$/)) {
      if (request.method === "GET") return listEmailDeliveries(request, env);
      if (request.method === "POST") return queueRecoveryDelivery(request, env);
      return json({ error: "not_found" }, 404);
    }
    const deliveryDispatchMatch = url.pathname.match(/^\/api\/admin\/recovery\/deliveries\/([^/]+)\/dispatch\/?$/);
    if (deliveryDispatchMatch) {
      let deliveryId: string;
      try { deliveryId = decodeURIComponent(deliveryDispatchMatch[1]); }
      catch { return json({ error: "invalid_id" }, 400); }
      if (request.method === "POST") return dispatchRecoveryDelivery(request, env, deliveryId);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/admin\/recovery\/redeem\/?$/)) {
      if (request.method === "POST") return redeemRecoveryToken(request, env);
      return json({ error: "not_found" }, 404);
    }
    if (url.pathname.match(/^\/api\/analytics\/summary\/?$/)) {
      if (request.method !== "GET") return json({ error: "not_found" }, 404);
      return analyticsSummary({ request, env });
    }
    const match = url.pathname.match(/^\/api\/mews\/([a-z-]+)\/?$/);
    if (match) {
      // A Studio-originating request must never reach a live Mews handler.
      const referer = request.headers.get("Referer");
      if (referer) {
        try {
          if (["/booking/studio", "/booking/studio/"].includes(new URL(referer).pathname))
            return json({ error: "studio_live_api_disabled" }, 403);
        } catch { /* ignore malformed referer */ }
      }
      const handler = ROUTES[match[1]]?.[request.method.toUpperCase()];
      if (!handler) return json({ error: "not_found" }, 404);
      const handlerCtx = { request, env, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      if (match[1] !== "availability" || request.method.toUpperCase() !== "POST") {
        return handler(handlerCtx);
      }
      // COW-157 guest rate geo targeting: the Mews handler stays D1-free (Mews
      // remains the ARI authority); this routing layer filters the merged
      // availability payload by ref_geo_rules for the guest's region.
      const response = await handler(handlerCtx);
      if (response.status !== 200 || !env.DB) return response;
      const guestRegion = countryToGeoRegion((request as { cf?: { country?: string } }).cf?.country);
      if (!guestRegion) return response;
      try {
        const payload = await response.clone().json() as Record<string, any>;
        const tenantId = env.TENANT_ID?.trim() || "urban-cowboy";
        const filtered = await filterAvailabilityByGeoTargeting(env.DB, tenantId, payload, guestRegion);
        return new Response(JSON.stringify(filtered), { status: response.status, headers: response.headers });
      } catch (error) {
        // Geo targeting must never break booking: serve the unfiltered Mews payload.
        console.warn("[rate-geo] availability filtering failed; serving unfiltered rates", error);
        return response;
      }
    }
    // Unknown /api/* paths and unsupported methods must fail explicitly instead of
    // falling through to the static SPA fallback (which would answer 200 HTML).
    let decodedPathname = url.pathname;
    try {
      decodedPathname = decodeURIComponent(url.pathname);
    } catch {
      // Malformed path encoding is not routable; retain the raw path so /api/*
      // still fails closed rather than reaching the SPA asset fallback.
    }
    if (decodedPathname.startsWith("/api")) {
      return json({ error: "not_found" }, 404);
    }
    // Front statique + fallback SPA (géré par le binding ASSETS).
    return env.ASSETS.fetch(request);
}

/** 
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Admin API access uses the same-origin server-side proxy in admin-app;
    // the browser never calls this Worker cross-origin with credentials.
    return handleRequest(request, env, ctx);
  },

  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      runScheduledCalendarRefresh(env, controller.scheduledTime).catch(() => undefined),
    );
  },
};
*/

const ALLOWED_ORIGINS = new Set([
  "https://ais-dev-3egsfzsmrpsyu3k3v4xusq-164220514668.us-east1.run.app",
  "https://ais-dev-seifebvmgrj4vem2s7if4l-870305483787.us-east1.run.app",
  "https://ais-dev-v2nxmda3bwdnfvo7i4bwwc-164220514668.us-east1.run.app/"
]);

function applyCors(response: Response, origin: string | null): Response {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get("Origin");

    if (request.method === "OPTIONS" && origin && ALLOWED_ORIGINS.has(origin)) {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, CF-Access-Client-Id, CF-Access-Client-Secret",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin",
        },
      });
    }

    const response = await handleRequest(request, env, ctx);
    return applyCors(response, origin);
  },

  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      runScheduledCalendarRefresh(env, controller.scheduledTime).catch(() => undefined),
    );
  },
};
