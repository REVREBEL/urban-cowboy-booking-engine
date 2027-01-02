import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { bootstrapApi, isStudioRoute, roomsApi } from "@lib/api/transport";
import { buildRooms, shapeProducts } from "@lib/rooms/shaping";
import { STUDIO_HOTEL, studioPhotoRoomCatalog } from "@lib/rooms/studioFixtures";
import { mandatoryReveillon, productLineTotal } from "@lib/extras/extrasFiltering";
import { nights as countNights } from "@lib/formatting/format";
import { getLang } from "@lib/utils/lang";
import type { AddonSchedulePreference, ProductPresentation } from "@/types/add-on-cms";
import type { HotelConfig, ShapedProduct, ShapedRate, ShapedRoom } from "@/types/mews";

export type Step =
  | "dates"
  | "results"
  | "rates"
  | "guest"
  | "upgrade"
  | "extras"
  | "payment"
  | "confirmation";

export const STEP_ORDER: readonly Step[] = [
  "dates",
  "results",
  "rates",
  "guest",
  "upgrade",
  "extras",
  "payment",
  "confirmation",
];

export const DEFAULT_PROPERTIES = ["hotel", "creole", "villas"];

const DEEP_STEPS: readonly Step[] = ["rates", "guest", "upgrade", "extras", "payment"];

export interface BookingState {
  step: Step;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants: number;
  accessible: boolean;
  voucherCode: string;
  properties: string[];
  roomTypeId: string | null;
  rateId: string | null;
  productIds: string[];
  rgid: string | null;
}

function readUrl(): Partial<BookingState> {
  if (typeof window === "undefined") return {};
  const q = new URLSearchParams(window.location.search);
  const num = (k: string, fallback: number) => {
    const v = Number.parseInt(q.get(k) ?? "", 10);
    return Number.isFinite(v) ? v : fallback;
  };
  const stepRaw = q.get("step") as Step | null;
  const out: Partial<BookingState> = {};
  if (q.get("in")) out.checkIn = q.get("in")!;
  if (q.get("out")) out.checkOut = q.get("out")!;
  if (q.has("adults")) out.adults = num("adults", 2);
  if (q.has("children")) out.children = num("children", 0);
  if (q.has("babies")) out.infants = num("babies", 0);
  if (q.get("accessible") === "1" || q.get("accessible") === "true") out.accessible = true;
  if (q.get("voucher")) out.voucherCode = q.get("voucher")!;
  if (q.get("props")) out.properties = q.get("props")!.split(",").filter(Boolean);
  if (q.get("cat")) out.roomTypeId = q.get("cat");
  if (q.get("rate")) out.rateId = q.get("rate");
  if (q.get("products")) out.productIds = q.get("products")!.split(",").filter(Boolean);
  if (q.get("rgid")) out.rgid = q.get("rgid");
  if (out.rgid) out.step = "confirmation";
  else if (stepRaw && STEP_ORDER.includes(stepRaw)) out.step = stepRaw;
  return out;
}

/**
 * Serializes only non-personal booking criteria into the shareable URL.
 * Guest PII is intentionally never stored in query parameters.
 */
function writeUrl(s: BookingState): void {
  if (typeof window === "undefined") return;
  const current = new URLSearchParams(window.location.search);
  const q = new URLSearchParams();
  if (s.checkIn) q.set("in", s.checkIn);
  if (s.checkOut) q.set("out", s.checkOut);
  q.set("adults", String(s.adults));
  if (s.children) q.set("children", String(s.children));
  if (s.infants) q.set("babies", String(s.infants));
  if (s.accessible) q.set("accessible", "1");
  if (s.voucherCode) q.set("voucher", s.voucherCode);
  if (s.properties.length && s.properties.length < DEFAULT_PROPERTIES.length) {
    q.set("props", s.properties.join(","));
  }
  if (s.step !== "dates") q.set("step", s.step);
  if (s.roomTypeId) q.set("cat", s.roomTypeId);
  if (s.rateId) q.set("rate", s.rateId);
  if (s.productIds.length) q.set("products", s.productIds.join(","));
  if (s.rgid) q.set("rgid", s.rgid);
  if (getLang() === "fr") q.set("lang", "fr");
  for (const key of ["party", "dog", "interest", "interest2"] as const) {
    const value = current.get(key);
    if (value) q.set(key, value);
  }
  if (
    window.location.pathname === "/booking/studio" ||
    window.location.pathname === "/booking/studio/"
  ) {
    const layout = current.get("roomLayout");
    if (layout === "photo" || layout === "card") q.set("roomLayout", layout);
  }
  const photoPath = current.get("photoPath");
  if (photoPath === "journal" || photoPath === "rooms") q.set("photoPath", photoPath);
  const photoSource = current.get("photoSource");
  if (photoSource === "mews" || photoSource === "editorial") q.set("photoSource", photoSource);
  const qs = q.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, "", nextUrl);
}

const defaults: BookingState = {
  step: "dates",
  checkIn: "",
  checkOut: "",
  adults: 2,
  children: 0,
  infants: 0,
  accessible: false,
  voucherCode: "",
  properties: DEFAULT_PROPERTIES,
  roomTypeId: null,
  rateId: null,
  productIds: [],
  rgid: null,
};

export type SearchCriteriaUpdate = Partial<
  Pick<
    BookingState,
    | "checkIn"
    | "checkOut"
    | "adults"
    | "children"
    | "infants"
    | "accessible"
    | "voucherCode"
    | "properties"
  >
>;

export interface BookingContextValue extends BookingState {
  hotel: HotelConfig | null;
  hotelLoading: boolean;
  hotelError: boolean;
  hydrating: boolean;
  availableRooms: ShapedRoom[];
  setAvailableRooms: (rooms: ShapedRoom[]) => void;
  selectedRoom: ShapedRoom | null;
  selectedRate: ShapedRate | null;
  products: ShapedProduct[];
  selectedProducts: ShapedProduct[];
  productsTotal: number;
  roomTotal: number;
  grandTotal: number;
  currency: string;
  addonPreferences: Record<string, AddonSchedulePreference>;
  selectedAddOnDisplayByProduct: Record<string, string>;
  productPresentations: Record<string, ProductPresentation>;
  airportTransfer: boolean;
  imageBaseUrl: string;
  nightsCount: number;
  guestsCount: number;
  resetVersion: number;
  reloadHotel: () => void;
  setSearch: (next: SearchCriteriaUpdate) => void;
  setProperties: (properties: string[]) => void;
  selectRoom: (room: ShapedRoom, rateId?: string) => void;
  selectRoomRate: (room: ShapedRoom, rate: ShapedRate) => void;
  toggleProduct: (id: string) => void;
  setProductPresentation: (id: string, presentation: ProductPresentation | null) => void;
  setAddonPreference: (displayId: string, preference: AddonSchedulePreference | null) => void;
  setSelectedAddOnDisplay: (productId: string, displayId: string | null) => void;
  setAirportTransfer: (value: boolean) => void;
  goTo: (step: Step) => void;
  resetAll: () => void;
}

const BookingCtx = createContext<BookingContextValue | null>(null);

export function BookingProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<BookingState>(() => ({ ...defaults, ...readUrl() }));
  const [hotel, setHotel] = useState<HotelConfig | null>(null);
  const [hotelLoading, setHotelLoading] = useState(true);
  const [hotelError, setHotelError] = useState(false);
  const [availableRooms, setAvailableRooms] = useState<ShapedRoom[]>([]);
  const [addonPreferences, setAddonPreferences] = useState<Record<string, AddonSchedulePreference>>({});
  const [selectedAddOnDisplayByProduct, setSelectedAddOnDisplayByProduct] = useState<Record<string, string>>({});
  const [productPresentations, setProductPresentations] = useState<Record<string, ProductPresentation>>({});
  const [airportTransfer, setAirportTransfer] = useState(false);
  const [hydrating, setHydrating] = useState<boolean>(() =>
    Boolean(
      DEEP_STEPS.includes(state.step) &&
        state.roomTypeId &&
        ((state.checkIn && state.checkOut) || isStudioRoute()),
    ),
  );
  const [resetVersion, setResetVersion] = useState(0);

  useEffect(() => {
    writeUrl(state);
  }, [state]);

  const loadHotel = useCallback(() => {
    setHotelLoading(true);
    setHotelError(false);
    if (isStudioRoute()) {
      setHotel(STUDIO_HOTEL);
      setHotelLoading(false);
      return;
    }
    void bootstrapApi
      .hotel()
      .then((nextHotel) => setHotel(nextHotel))
      .catch(() => setHotelError(true))
      .finally(() => setHotelLoading(false));
  }, []);

  useEffect(() => {
    loadHotel();
  }, [loadHotel]);

  useEffect(() => {
    if (!hydrating) return;
    if (isStudioRoute()) {
      setAvailableRooms(studioPhotoRoomCatalog());
      setHydrating(false);
      return;
    }
    if (hotelLoading) return;
    if (!hotel) {
      setState((prev) => ({ ...prev, step: "results" }));
      setHydrating(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    void roomsApi
      .availability(
        {
          startUtc: state.checkIn,
          endUtc: state.checkOut,
          adults: state.adults,
          children: state.children,
          infants: state.infants,
          properties: state.properties.length ? state.properties : ["hotel"],
          voucherCode: state.voucherCode || undefined,
          languageCode: getLang() === "fr" ? "fr-FR" : "en-US",
          currencyCode: hotel.DefaultCurrencyCode || "USD",
        },
        controller.signal,
      )
      .then((avail) => {
        if (!cancelled) setAvailableRooms(buildRooms(avail, hotel));
      })
      .catch(() => {
        if (!cancelled) setState((prev) => ({ ...prev, step: "results" }));
      })
      .finally(() => {
        if (!cancelled) setHydrating(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // Intentionally rehydrates deep-linked URLs on boot once hotel config settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrating, hotelLoading, hotel]);

  const products = useMemo(() => shapeProducts(hotel), [hotel]);

  const validProductsFor = useCallback(
    (ids: string[], roomProperty: string | null | undefined) => {
      if (!products.length) return ids;
      const allowed = new Set(
        products
          .filter((product) => !product.property || product.property === roomProperty)
          .map((product) => product.id),
      );
      return ids.filter((id) => allowed.has(id));
    },
    [products],
  );

  const setSearch = useCallback((next: SearchCriteriaUpdate) => {
    setAvailableRooms([]);
    setAddonPreferences({});
    setSelectedAddOnDisplayByProduct({});
    setProductPresentations({});
    setAirportTransfer(false);
    setState((prev) => ({
      ...prev,
      ...next,
      roomTypeId: null,
      rateId: null,
      productIds: [],
      rgid: null,
    }));
  }, []);

  const setProperties = useCallback((properties: string[]) => {
    setAvailableRooms([]);
    setState((prev) => ({
      ...prev,
      properties,
      roomTypeId: null,
      rateId: null,
    }));
  }, []);

  const selectRoom = useCallback(
    (room: ShapedRoom, rateId?: string) => {
      setState((prev) => ({
        ...prev,
        roomTypeId: room.roomTypeId,
        rateId: rateId ?? null,
        productIds: validProductsFor(prev.productIds, room.property),
        step: "rates",
      }));
    },
    [validProductsFor],
  );

  const selectRoomRate = useCallback(
    (room: ShapedRoom, rate: ShapedRate) => {
      setState((prev) => ({
        ...prev,
        roomTypeId: room.roomTypeId,
        rateId: rate.rateId,
        productIds: validProductsFor(prev.productIds, room.property),
      }));
    },
    [validProductsFor],
  );

  const toggleProduct = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      productIds: prev.productIds.includes(id)
        ? prev.productIds.filter((item) => item !== id)
        : [...prev.productIds, id],
    }));
  }, []);

  const setProductPresentation = useCallback(
    (id: string, presentation: ProductPresentation | null) => {
      setProductPresentations((current) => {
        if (!presentation) {
          if (!(id in current)) return current;
          const next = { ...current };
          delete next[id];
          return next;
        }
        return { ...current, [id]: presentation };
      });
    },
    [],
  );

  const setAddonPreference = useCallback(
    (displayId: string, preference: AddonSchedulePreference | null) => {
      setAddonPreferences((current) => {
        if (!preference) {
          if (!(displayId in current)) return current;
          const next = { ...current };
          delete next[displayId];
          return next;
        }
        return { ...current, [displayId]: preference };
      });
    },
    [],
  );

  const setSelectedAddOnDisplay = useCallback((productId: string, displayId: string | null) => {
    setSelectedAddOnDisplayByProduct((current) => {
      if (!displayId) {
        if (!(productId in current)) return current;
        const next = { ...current };
        delete next[productId];
        return next;
      }
      return { ...current, [productId]: displayId };
    });
  }, []);

  const goTo = useCallback((step: Step) => {
    setState((prev) => ({ ...prev, step }));
  }, []);

  const resetAll = useCallback(() => {
    setAvailableRooms([]);
    setAddonPreferences({});
    setSelectedAddOnDisplayByProduct({});
    setProductPresentations({});
    setAirportTransfer(false);
    setState({ ...defaults });
    setResetVersion((version) => version + 1);
  }, []);

  const selectedRoom = useMemo(
    () =>
      state.roomTypeId
        ? (availableRooms.find((room) => room.roomTypeId === state.roomTypeId) ?? null)
        : null,
    [availableRooms, state.roomTypeId],
  );

  const selectedRate = useMemo(
    () =>
      selectedRoom && state.rateId
        ? (selectedRoom.rates.find((rate) => rate.rateId === state.rateId) ?? null)
        : null,
    [selectedRoom, state.rateId],
  );

  const imageBaseUrl = hotel?.ImageBaseUrl ?? "";

  const nightsCount = useMemo(
    () => (state.checkIn && state.checkOut ? countNights(state.checkIn, state.checkOut) : 0),
    [state.checkIn, state.checkOut],
  );

  const guestsCount = state.adults + state.children + state.infants;

  const currency = selectedRate?.currency ?? hotel?.DefaultCurrencyCode ?? "USD";

  // Auto-include mandatory Reveillon gala add-ons when stay covers Dec 24 / Dec 31.
  useEffect(() => {
    if (!selectedRoom || !state.checkIn || !state.checkOut || !products.length) return;
    const forcedIds = [
      mandatoryReveillon(products, selectedRoom.property ?? null, "noel", state.checkIn, state.checkOut),
      mandatoryReveillon(products, selectedRoom.property ?? null, "sylvestre", state.checkIn, state.checkOut),
    ]
      .filter((item): item is ShapedProduct => Boolean(item))
      .map((item) => item.id);
    if (!forcedIds.length) return;
    setState((prev) => {
      const missing = forcedIds.filter((id) => !prev.productIds.includes(id));
      return missing.length ? { ...prev, productIds: [...prev.productIds, ...missing] } : prev;
    });
  }, [selectedRoom, state.checkIn, state.checkOut, products]);

  const selectedProducts = useMemo(
    () => products.filter((product) => state.productIds.includes(product.id)),
    [products, state.productIds],
  );

  const productsTotal = useMemo(
    () =>
      selectedProducts.reduce(
        (sum, product) => sum + productLineTotal(product, nightsCount, guestsCount),
        0,
      ),
    [selectedProducts, nightsCount, guestsCount],
  );

  const roomTotal = selectedRate?.totalGross ?? selectedRoom?.fromGross ?? 0;
  const grandTotal = roomTotal + productsTotal;

  const value = useMemo<BookingContextValue>(
    () => ({
      ...state,
      hotel,
      hotelLoading,
      hotelError,
      hydrating,
      availableRooms,
      setAvailableRooms,
      selectedRoom,
      selectedRate,
      products,
      selectedProducts,
      productsTotal,
      roomTotal,
      grandTotal,
      currency,
      addonPreferences,
      selectedAddOnDisplayByProduct,
      productPresentations,
      airportTransfer,
      imageBaseUrl,
      nightsCount,
      guestsCount,
      resetVersion,
      reloadHotel: loadHotel,
      setSearch,
      setProperties,
      selectRoom,
      selectRoomRate,
      toggleProduct,
      setProductPresentation,
      setAddonPreference,
      setSelectedAddOnDisplay,
      setAirportTransfer,
      goTo,
      resetAll,
    }),
    [
      state,
      hotel,
      hotelLoading,
      hotelError,
      hydrating,
      availableRooms,
      selectedRoom,
      selectedRate,
      products,
      selectedProducts,
      productsTotal,
      roomTotal,
      grandTotal,
      currency,
      addonPreferences,
      selectedAddOnDisplayByProduct,
      productPresentations,
      airportTransfer,
      imageBaseUrl,
      nightsCount,
      guestsCount,
      resetVersion,
      loadHotel,
      setSearch,
      setProperties,
      selectRoom,
      selectRoomRate,
      toggleProduct,
      setProductPresentation,
      setAddonPreference,
      setSelectedAddOnDisplay,
      goTo,
      resetAll,
    ],
  );

  return <BookingCtx.Provider value={value}>{children}</BookingCtx.Provider>;
}

export function useBooking(): BookingContextValue {
  const ctx = useContext(BookingCtx);
  if (!ctx) throw new Error("useBooking must be used within BookingProvider");
  return ctx;
}
