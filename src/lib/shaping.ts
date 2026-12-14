// Shaping des réponses Mews en objets prêts pour l'UI.
// Règles clés (vérifiées sur la demo) :
//  • Groupement par RoomCategoryId.
//  • Prix « à partir de » = min des GrossValue NON-NULL (certains combos → null).
//  • Tarifs triés prix croissant ; le moins cher = « Meilleur prix ».
//  • MaxPrice = prix barré (avant remise) éventuel.

import type {
  AvailabilityResponse,
  HotelConfig,
  Product,
  RateGroup,
  MewsAmount,
  MultiCurrencyAmount,
  ShapedProduct,
  ShapedRate,
  ShapedRoom,
} from "../types/mews";
import { loc } from "./format.ts";
import { rateRegionEligible } from "../shared/policy-targeting.ts";
import { getLang } from "./lang.ts";
import { resolveRoomMerchandising } from "./roomMerchandising.ts";
import { isSystemFeeProductId, knownAddOnKey, knownRateGroupKey } from "./catskillsMewsIds.ts";
import { t } from "../i18n.ts";

type MoneyParts = {
  currency: string;
  gross: number | null;
  net: number | null;
  tax: number | null;
  source: MewsAmount | null;
};

function amountFor(amount: MultiCurrencyAmount | undefined | null, preferredCurrency: string): MoneyParts {
  const entries = amount ? (Object.entries(amount).filter(([, v]) => !!v) as [string, MewsAmount][]) : [];
  let selected: [string, MewsAmount] | null = null;
  const preferred = amount?.[preferredCurrency];
  if (preferred) selected = [preferredCurrency, preferred];
  else selected = entries[0] ?? null;

  if (!selected) {
    return { currency: preferredCurrency, gross: null, net: null, tax: null, source: null };
  }

  const [currency, source] = selected;
  const gross = typeof source.GrossValue === "number" ? source.GrossValue : null;
  const net = typeof source.NetValue === "number" ? source.NetValue : null;
  const taxValues = Array.isArray(source.TaxValues) ? source.TaxValues : [];
  const taxFromValues = taxValues.reduce((sum, item) => sum + (typeof item?.Value === "number" ? item.Value : 0), 0);
  const tax =
    taxValues.length > 0
      ? +taxFromValues.toFixed(2)
      : gross != null && net != null
        ? +(gross - net).toFixed(2)
        : null;

  return { currency, gross, net, tax, source };
}

// Legacy demo-only city-tax extraction. Kept temporarily so the existing Martinique
// breakdown remains stable while the generic net/tax model becomes the primary source.
function taxeSejourGross(source: MewsAmount | null): number | null {
  const items = source?.Breakdown?.Items;
  if (!Array.isArray(items)) return null;
  const gross = items
    .filter((i) => typeof i?.TaxRateCode === "string" && /-0%$/.test(i.TaxRateCode))
    .reduce((s, i) => s + (i.NetValue ?? 0) + (i.TaxValue ?? 0), 0);
  return gross > 0 ? +gross.toFixed(2) : null;
}

// Tarifs NON réservables depuis ce booking engine (ex. « Tarif Partenaires Actif
// (CSE,COS,Asso.) », réservé à un canal dédié) → exclus des résultats.
const EXCLUDED_RATE = /\bcse\b|partenaire|\bcos\b/i;
export const isBookingExcludedRate = (name: string): boolean => EXCLUDED_RATE.test(name);

export interface GeoTargetingRule {
  rateId: string;
  mode: string;
  regionIds: string[];
}
export interface GeoTargetingRules {
  [rateId: string]: GeoTargetingRule;
}
export function buildRooms(avail: AvailabilityResponse, hotel: HotelConfig | null, lang = "fr-FR", geoRules?: GeoTargetingRules, guestRegion?: string): ShapedRoom[] {
  const rateById = new Map(avail.Rates.map((r) => [r.Id, r]));
  const groupById = new Map<string, RateGroup>(avail.RateGroups.map((g) => [g.Id, g]));
  const categoryById = new Map((hotel?.RoomCategories ?? []).map((c) => [c.Id, c]));

  const rooms: ShapedRoom[] = [];

  for (const rca of avail.RoomCategoryAvailabilities) {
    // Meilleur prix par tarif (min sur toutes les occupations renvoyées).
    const currency = hotel?.DefaultCurrencyCode || "EUR";
    const byRate = new Map<
      string,
      {
        currency: string;
        totalGross: number | null;
        totalNet: number | null;
        totalTax: number | null;
        perNightGross: number | null;
        perNightNet: number | null;
        perNightTax: number | null;
        maxGross: number | null;
        maxNet: number | null;
        maxTax: number | null;
        citySejour: number | null;
      }
    >();

    for (const occ of rca.RoomOccupancyAvailabilities ?? []) {
      for (const p of occ.Pricing ?? []) {
        const total = amountFor(p.Price?.TotalAmount, currency);
        if (total.gross == null) continue; // ignore null/unpriced combinations
        const perNight = amountFor(
          p.Price?.AverageAmountPerTimeUnit ?? p.Price?.AverageAmountPerNight,
          total.currency,
        );
        const max = amountFor(p.MaxPrice?.TotalAmount, total.currency);
        const citySejour = taxeSejourGross(total.source);
        const prev = byRate.get(p.RateId);
        if (!prev || (prev.totalGross != null && total.gross < prev.totalGross)) {
          byRate.set(p.RateId, {
            currency: total.currency,
            totalGross: total.gross,
            totalNet: total.net,
            totalTax: total.tax,
            perNightGross: perNight.gross,
            perNightNet: perNight.net,
            perNightTax: perNight.tax,
            maxGross: max.gross,
            maxNet: max.net,
            maxTax: max.tax,
            citySejour,
          });
        }
      }
    }

    const rates: ShapedRate[] = [];
    for (const [rateId, price] of byRate) {
      const rate = rateById.get(rateId);
      const name = loc(rate?.Name, "Tarif");
      if (isBookingExcludedRate(name)) continue; // tarif CSE/partenaires : non réservable ici
      const group = rate ? groupById.get(rate.RateGroupId) : undefined;
      const useMax =
        price.maxGross != null &&
        price.totalGross != null &&
        price.maxGross > price.totalGross;

      rates.push({
        rateId,
        rateGroupId: rate?.RateGroupId ?? "",
        knownRateGroup: rate?.RateGroupId ? knownRateGroupKey(rate.RateGroupId) : null,
        name,
        description: loc(rate?.Description ?? null, ""),
        isPrivate: rate?.IsPrivate ?? false,
        currency: price.currency,
        totalGross: price.totalGross,
        totalNet: price.totalNet,
        totalTax: price.totalTax,
        perNightGross: price.perNightGross,
        perNightNet: price.perNightNet,
        perNightTax: price.perNightTax,
        maxGross: useMax ? price.maxGross : null,
        maxNet: useMax ? price.maxNet : null,
        maxTax: useMax ? price.maxTax : null,
        citySejour: price.citySejour,
        settlement: {
          type: group?.SettlementType ?? "Automatic",
          action: group?.SettlementAction ?? "ChargeCreditCard",
          isAutomatic: (group?.SettlementType ?? "Automatic") === "Automatic",
          trigger: group?.SettlementTrigger ?? null,
          offset: group?.SettlementOffset ?? null,
          value: group?.SettlementValue ?? null,
          flatValue: group?.SettlementFlatValue ?? null,
          currencyCode: group?.SettlementCurrencyCode ?? null,
          maximumTimeUnits: group?.SettlementMaximumTimeUnits ?? null,
        },
      });
    }

    // On ne propose QUE des tarifs payables EN LIGNE : règlement `Automatic`
    // (→ Mews renvoie un PaymentRequestId → redirection carte). Les tarifs en
    // règlement `Manual` (« paiement à l'arrivée ») sont exclus : pas de résa sans paiement.
        // Apply geo targeting rules if provided
    let geoFilteredRates = rates;
    if (geoRules && guestRegion) {
      geoFilteredRates = rates.filter((rate) => {
        const rule = geoRules[rate.rateId];
        if (!rule) return true; // No rule = allow
        return rateRegionEligible(rule.mode as any, guestRegion, rule.regionIds);
      });
    }

    // On ne propose QUE des tarifs payables EN LIGNE : règlement `Automatic`
    // (→ Mews renvoie un PaymentRequestId → redirection carte). Les tarifs en
    // règlement `Manual` ("paiement à l'arrivée") sont exclus : pas de résa sans paiement.
    const payableRates = geoFilteredRates.filter((r) => r.settlement.isAutomatic);

    if (!payableRates.length) continue; // aucun tarif payable en ligne → chambre non proposée

    payableRates.sort((a, b) => (a.totalGross ?? Infinity) - (b.totalGross ?? Infinity));
    const fromGross = payableRates[0]?.totalGross ?? null;

    const cat = categoryById.get(rca.RoomCategoryId);
    // Catégorie renvoyée par getAvailability mais ABSENTE du catalogue configuration/get
    // (catégorie masquée / edge Mews) → aucune donnée présentable (nom, photo,
    // hébergement) → on l'ignore plutôt que d'afficher une carte « Hébergement » vide.
    if (!cat) continue;
    const roomName = loc(cat.Name, "Hébergement");
    const merchandisingResolution = resolveRoomMerchandising(rca.RoomCategoryId, roomName);
    rooms.push({
      roomTypeId: rca.RoomCategoryId,
      categoryId: rca.RoomCategoryId,
      name: roomName,
      description: loc(cat.Description ?? null, ""),
      imageIds: cat?.ImageIds ?? [],
      normalBedCount: cat?.NormalBedCount ?? 0,
      extraBedCount: cat?.ExtraBedCount ?? 0,
      roomClass: cat?.SpaceType ?? "Room",
      spaceType: cat?.SpaceType ?? "Room",
      availableRoomCount: rca.AvailableRoomCount,
      capacity: (cat?.NormalBedCount ?? 0) + (cat?.ExtraBedCount ?? 0),
      rates: payableRates,
      fromGross,
      property: cat?.Property ?? null,
      merchandising: merchandisingResolution?.merchandising ?? null,
      merchandisingSource: merchandisingResolution?.source ?? null,
    });
  }

  // Cartes triées « à partir de » croissant (les sans-prix en dernier).
  rooms.sort((a, b) => (a.fromGross ?? Infinity) - (b.fromGross ?? Infinity));
  return rooms;
}

// Chambres proposées en surclassement : plus chères que le total courant, triées,
// limitées aux 4 meilleures. (Différentiel = room.fromGross - currentTotal.)
export function upgradeRooms(rooms: ShapedRoom[], current: ShapedRoom | null, currentTotal: number): ShapedRoom[] {
  if (!current) return [];
  return rooms
    .filter(
      (r) =>
        r.roomTypeId !== current.roomTypeId &&
        // Upgrade within the same property group only; never cross properties.
        r.property === current.property &&
        r.fromGross != null &&
        r.fromGross > currentTotal + 0.5,
    )
    .sort((a, b) => (a.fromGross ?? 0) - (b.fromGross ?? 0))
    .slice(0, 4);
}

// Bénéfices d'un surclassement vs la chambre courante (chips localisées).
export function upgradeBenefits(from: ShapedRoom, to: ShapedRoom): string[] {
  const out: string[] = [];
  const SPACE_RANK: Record<string, number> = { Bed: 0, Room: 1, Suite: 2, Apartment: 3, Villa: 4 };
  if ((SPACE_RANK[to.spaceType] ?? 1) > (SPACE_RANK[from.spaceType] ?? 1))
    out.push(t("upgradeBenefit.space", { label: spaceLabel(to.spaceType) }));
  const capDelta = to.capacity - from.capacity;
  if (capDelta > 0) out.push(t("upgradeBenefit.capacity", { count: to.capacity, delta: capDelta }));
  const bedDelta = to.normalBedCount + to.extraBedCount - (from.normalBedCount + from.extraBedCount);
  if (bedDelta > 0) out.push(t("upgradeBenefit.beds", { count: bedDelta }));
  if (!out.length) out.push(t("upgradeBenefit.comfort"));
  return out.slice(0, 3);
}

// Libellés localisés (FR/EN) des types d'espace Mews.
const SPACE_LABELS: Record<string, { fr: string; en: string }> = {
  Room: { fr: "Chambre", en: "Room" },
  Apartment: { fr: "Appartement", en: "Apartment" },
  Villa: { fr: "Villa", en: "Villa" },
  Bed: { fr: "Lit", en: "Bed" },
  Dorm: { fr: "Dortoir", en: "Dorm" },
  Suite: { fr: "Suite", en: "Suite" },
};
export const spaceLabel = (s: string) => SPACE_LABELS[s]?.[getLang()] ?? s;

// Produits → upsells. On retient les extras optionnels dans la devise par défaut
// de l'établissement afin de ne jamais mélanger des devises dans le panier.
export function shapeProducts(hotel: HotelConfig | null, lang = "fr-FR"): ShapedProduct[] {
  if (!hotel?.Products) return [];
  const currency = hotel.DefaultCurrencyCode || "EUR";
  return hotel.Products.filter(
    (p: Product) =>
      !p.AlwaysIncluded &&
      !isSystemFeeProductId(p.Id) &&
      typeof p.Prices?.[currency] === "number" &&
      p.Prices[currency] > 0,
  )
    .map((p) => ({
      id: p.Id,
      knownAddOn: knownAddOnKey(p.Id),
      name: loc(p.Name, "Extra").trim(),
      description: loc(p.Description ?? null, ""),
      price: p.Prices[currency] as number,
      currency,
      chargingMode: p.ChargingMode ?? "",
      imageId: p.ImageId,
      property: p.Property ?? null,
    }))
    // dédup par (hébergement + nom) : un même extra existe dans plusieurs configs avec
    // des Id distincts → on garde une entrée PAR hébergement (sinon on mélange les configs).
    .filter(
      (p, i, arr) =>
        arr.findIndex((q) => q.property === p.property && q.name.toLowerCase() === p.name.toLowerCase()) === i,
    )
    .sort((a, b) => a.price - b.price);
}

// Catégorisation heuristique des extras par mots-clés (Mews n'expose pas les noms
// de catégories de produits). Robuste pour la demo comme pour la prod.
const PRODUCT_CATEGORIES: { key: string; label: string; test: RegExp }[] = [
  {
    key: "food",
    label: "Restauration",
    test: /breakfast|petit.?d[ée]j|d[ée]jeuner|d[îi]ner|dinner|repas|food|beverage|boisson|burger|beer|bi[èe]re|brunch|pension|menu|caf[ée]|wine|vin|champagne|snack|fr[üu]hst[üu]ck/i,
  },
  {
    key: "wellness",
    label: "Bien-être & Spa",
    test: /spa|massage|soin|wellness|sauna|hammam|jacuzzi|beaut[ée]|fitness|yoga|d[ée]tente/i,
  },
  {
    key: "activities",
    label: "Activités & Excursions",
    test: /tour|excursion|ticket|billet|disney|visite|activit|plong[ée]e|catamaran|snorkel|kayak|jet.?ski|randonn[ée]e|ski|golf|cours|exp[ée]rience/i,
  },
  {
    key: "transfer",
    label: "Transferts & Mobilité",
    test: /transfer|transfert|navette|shuttle|taxi|a[ée]roport|airport|voiture|parking/i,
  },
  {
    key: "services",
    label: "Services & Confort",
    test: /housekeeping|m[ée]nage|nettoyage|cleaning|pet|animal|linge|lin(?:n)?en|laundry|blanchisserie|membership|conciergerie|lit b[ée]b[ée]|baby|crib|check|wifi|bed/i,
  },
];

// Forfait boisson « 1er prix » d'un hébergement : le plus petit crédit boisson dispo
// (pré-sélectionné pour les visiteurs US/Canada). null si l'hébergement n'en propose pas.
export function cheapestDrinkProduct(products: ShapedProduct[], property: string | null): ShapedProduct | null {
  return (
    products
      .filter(
        (p) =>
          (!p.property || p.property === property) &&
          /boisson|drink|beverage|forfait|cr[ée]dit/i.test(`${p.name} ${p.description}`),
      )
      .sort((a, b) => a.price - b.price)[0] ?? null
  );
}

// Meals already included in a property's rate should not be offered twice.
// Keep premium experiences (floating breakfast or beach dinner) and lunch/full-board
// products, which are not equivalent to standard included breakfast or dinner.
const MEAL_KEEP = /flottant|floating|plage|beach/i;
const BREAKFAST_OR_DINNER = /petit.?d[ée]j|breakfast|fr[üu]hst[üu]ck|d[îi]ner|dinner/i;

export function isHotelIncludedMeal(p: ShapedProduct): boolean {
  const hay = `${p.name} ${p.description}`;
  if (MEAL_KEEP.test(hay)) return false;
  return BREAKFAST_OR_DINNER.test(hay);
}

// ── Réveillons obligatoires selon les dates ─────────────────────────────────
// Le réveillon de Noël (soir du 24/12) et de la Saint-Sylvestre (soir du 31/12) ne sont
// proposés que si le séjour couvre la nuit concernée — et alors ils sont AUTO-inclus &
// non décochables. Hors de ces dates : masqués et retirés. Rattachés à un hébergement.
const REVEILLON_NOEL = /r[ée]veillon.*no[eë]l/i;
const REVEILLON_SYLVESTRE = /r[ée]veillon.*sylvestre/i;
export const isReveillonProduct = (p: ShapedProduct): boolean =>
  REVEILLON_NOEL.test(p.name) || REVEILLON_SYLVESTRE.test(p.name);

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

// La nuit du (mois/jour) est-elle passée sur place ? Vrai si cette date fait partie des
// nuits du séjour [checkIn, checkOut) — c.-à-d. qu'on est présent CE soir-là.
// Optimized: replaces a day-by-day Date allocation loop (up to 400 iterations) with O(1)
// ISO string range checks across candidate stay years.
export function stayCoversNight(checkIn: string, checkOut: string, month: number, day: number): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}/.test(checkOut)) return false;
  if (checkIn >= checkOut) return false;

  const startYear = parseInt(checkIn.slice(0, 4), 10);
  const endYear = parseInt(checkOut.slice(0, 4), 10);
  const targetMD = `${pad2(month)}-${pad2(day)}`;

  for (let y = startYear; y <= endYear; y++) {
    // Validate target date exists in year y (e.g. handles Feb 29 in non-leap years)
    const testDate = new Date(Date.UTC(y, month - 1, day));
    if (testDate.getUTCMonth() + 1 !== month) continue;

    const targetIso = `${y}-${targetMD}`;
    if (targetIso >= checkIn && targetIso < checkOut) {
      return true;
    }
  }
  return false;
}

// Produit réveillon OBLIGATOIRE pour ce séjour + hébergement, ou null si les dates ne
// couvrent pas la soirée (24/12 pour Noël, 31/12 pour la Saint-Sylvestre).
export function mandatoryReveillon(
  products: ShapedProduct[],
  property: string | null,
  kind: "noel" | "sylvestre",
  checkIn: string,
  checkOut: string,
): ShapedProduct | null {
  if (!stayCoversNight(checkIn, checkOut, 12, kind === "noel" ? 24 : 31)) return null;
  const re = kind === "noel" ? REVEILLON_NOEL : REVEILLON_SYLVESTRE;
  return products.find((p) => (!p.property || p.property === property) && re.test(p.name)) ?? null;
}

export function productCategory(p: ShapedProduct): { key: string; label: string; order: number } {
  const hay = `${p.name} ${p.description}`;
  for (let i = 0; i < PRODUCT_CATEGORIES.length; i++) {
    if (PRODUCT_CATEGORIES[i].test.test(hay)) return { key: PRODUCT_CATEGORIES[i].key, label: PRODUCT_CATEGORIES[i].label, order: i };
  }
  return { key: "other", label: "Autres extras", order: 99 };
}

export function groupProducts<T extends ShapedProduct>(products: T[]): { key: string; label: string; items: T[] }[] {
  const map = new Map<string, { key: string; label: string; order: number; items: T[] }>();
  for (const p of products) {
    const c = productCategory(p);
    const g = map.get(c.key) ?? { ...c, items: [] };
    g.items.push(p);
    map.set(c.key, g);
  }
  return [...map.values()].sort((a, b) => a.order - b.order).map(({ key, label, items }) => ({ key, label, items }));
}

// Libellé localisé (FR/EN) du mode de facturation d'un produit.
const CHARGING_LABELS: Record<string, { fr: string; en: string }> = {
  Once: { fr: "une fois", en: "one-time" },
  PerPerson: { fr: "par personne", en: "per person" },
  PerNight: { fr: "par nuit", en: "per night" },
  PerTimeUnit: { fr: "par nuit", en: "per night" },
  PerPersonPerNight: { fr: "par personne / nuit", en: "per person / night" },
  PerNightPerPerson: { fr: "par personne / nuit", en: "per person / night" },
  PerPersonPerTimeUnit: { fr: "par personne / nuit", en: "per person / night" },
};
export const chargingLabel = (mode: string) => CHARGING_LABELS[mode]?.[getLang()] ?? "";
