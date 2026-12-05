import { useMemo, useState, type ReactNode, type FormEvent } from "react";
import { ArrowRight, CalendarDays, Check, Lock, Mail, ShieldCheck, Users, BedDouble, Sparkles, UserRound, XCircle } from "lucide-react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import "./manage-editorial.css";
import {
  ADD_ONS, ROOMS, SAMPLE_CODE, PROTOTYPE_NOW, type Reservation,
  findByArrivalAndEmail, findByConfirmation, priceStay, cancellationFee, modificationFee,
  insideFreeWindow, money, longDate, deadlineLabel, nightsBetween,
} from "./reservations";

type Step = "find" | "verify" | "overview" | "edit" | "review" | "cancel" | "done";
type Section = "dates" | "room" | "guests" | "addons" | "details";

const CTA = "group inline-flex w-full items-center justify-center gap-2 rounded-full bg-cowboy-umber px-6 py-4 font-label text-sm uppercase tracking-widest text-paper transition-colors hover:bg-smoke focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const GHOST = "inline-flex items-center justify-center gap-2 rounded-full border-2 border-cowboy-umber px-6 py-3.5 font-label text-sm uppercase tracking-widest text-cowboy-umber transition-colors hover:bg-alpine-linen focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const LABEL = "mb-1.5 block font-label text-xs font-bold uppercase tracking-wider text-cowboy-umber sm:text-sm";
const EYEBROW = "font-label text-xs uppercase tracking-widest text-copper";

/** Preview page variants share lookup, policies and confirmation behavior. */
export interface ManageReservationProps {
  variant?: "classic" | "editorial";
}

export function ManageReservation({ variant = "classic" }: ManageReservationProps) {
  const [step, setStep] = useState<Step>("find");
  const [original, setOriginal] = useState<Reservation | null>(null);
  const [draft, setDraft] = useState<Reservation | null>(null);
  const [section, setSection] = useState<Section>("dates");
  const [result, setResult] = useState<"modified" | "cancelled">("modified");

  const open = (r: Reservation) => { setOriginal(r); setDraft(structuredClone(r)); setStep("overview"); };
  const reset = () => { setOriginal(null); setDraft(null); setStep("find"); };
  const editorial = variant === "editorial";
  const stayPrice = original ? priceStay(original) : null;
  const stayRoom = original ? ROOMS.find((room) => room.id === original.roomId) : null;

  return (
    <div className={cn("relative min-h-screen bg-paper text-cowboy-umber", editorial && "manage-editorial")}>
      {editorial ? <>
        <header className={cn("manage-header z-20 text-paper", step === "find" ? "absolute inset-x-0 top-0" : "relative bg-smoke")}>
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-5 lg:px-12">
            <a href="/" className="font-heading text-2xl focus-visible:ring-2 focus-visible:ring-paper">Urban Cowboy</a>
            <a href="/manage" className="inline-flex min-h-11 items-center gap-2 font-label text-[11px] uppercase tracking-[0.22em] text-paper/80 transition hover:text-paper focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-paper">Back <ArrowCircle direction="right" /></a>
          </div>
        </header>
        {step === "find" && <section className="relative isolate overflow-hidden bg-smoke text-paper">
          <img src="/img/properties/hotel.webp" alt="Urban Cowboy property, illustrative prototype photo" className="absolute inset-0 -z-20 h-full w-full object-cover" fetchPriority="high" />
          <div className="absolute inset-0 -z-10 bg-smoke/60" />
          <div className="mx-auto max-w-7xl px-6 pb-10 pt-28 sm:pb-20 sm:pt-36 lg:px-12">
            <p className="mb-4 font-label text-sm">THE CATSKILLS · NEW YORK</p>
            <h2 className="max-w-xl font-heading text-4xl sm:text-6xl">Manage your stay.</h2>
            <p className="mt-4 max-w-md font-body text-base leading-relaxed">A little change of plans. The same warm welcome.</p>
          </div>
        </section>}
        <div className="border-b border-lake-forest/20 bg-paper-muted">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-6 py-3 lg:px-12">
            <span className="font-label text-xs text-lake-forest">PROTOTYPE · SAMPLE BOOKINGS · NO REAL CHANGES OR EMAILS</span>
            <span className="flex items-center gap-2 text-xs"><ShieldCheck className="size-4" aria-hidden="true" />{step === "find" ? "Every cost shown before you confirm" : `Reservation ${original?.confirmation ?? "lookup"}`}</span>
          </div>
        </div>
      </> : <header className="border-b-2 border-alpine-linen">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
          <a href="/" className="font-heading text-xl font-bold uppercase tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Urban Cowboy</a>
          <span className="rounded-full bg-alpine-linen px-3 py-1 font-label text-[11px] uppercase tracking-widest">Prototype · sample bookings</span>
          <a href="/manage-alternate" className="text-sm underline underline-offset-4">Alternate version</a>
        </div>
      </header>}
      <main className={cn("mx-auto px-5 py-10 sm:py-14", editorial ? "max-w-7xl lg:px-12" : "max-w-3xl")}>
        <div className={cn(editorial && original && step !== "verify" && "grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-16")}>
        <div className="manage-flow min-w-0">
        {step === "find" && <Find editorial={editorial} onFound={open} onNeedsCode={(r) => { setOriginal(r); setStep("verify"); }} />}
        {step === "verify" && original && <Verify email={original.email} onBack={reset} onVerified={() => open(original)} />}
        {step === "overview" && original && (
          <Overview r={original} onEdit={(s) => { setSection(s); setDraft(structuredClone(original)); setStep("edit"); }} onCancel={() => setStep("cancel")} onExit={reset} />
        )}
        {step === "edit" && original && draft && (
          <Edit section={section} original={original} draft={draft} setDraft={setDraft} onBack={() => setStep("overview")} onNext={() => setStep("review")} />
        )}
        {step === "review" && original && draft && (
          <Review original={original} draft={draft} onBack={() => setStep("edit")} onConfirm={() => { setOriginal(draft); setResult("modified"); setStep("done"); }} />
        )}
        {step === "cancel" && original && (
          <Cancel r={original} onBack={() => setStep("overview")} onConfirm={() => { setResult("cancelled"); setStep("done"); }} />
        )}
        {step === "done" && original && <Done r={original} kind={result} onManage={() => setStep("overview")} onExit={reset} />}
        </div>
        {editorial && original && stayPrice && stayRoom && step !== "verify" && <aside aria-label="Your stay summary" className="border-t border-lake-forest/30 pt-6 lg:sticky lg:top-8 lg:border-t-0 lg:border-l lg:pl-8 lg:pt-0">
          <p className="mb-4 font-label text-xs text-lake-forest">{result === "cancelled" && step === "done" ? "CANCELLED STAY" : "YOUR CATSKILLS STAY"}</p>
          <img src="/img/properties/hotel.webp" alt="Urban Cowboy Lodge bedroom, illustrative property photo" className="mb-2 aspect-[4/3] w-full object-cover" />
          <p className="mb-5 font-label text-xs">{step === "edit" || step === "review" ? "CURRENT RESERVATION · BEFORE CHANGES" : "CURRENT RESERVATION"}</p>
          <h2 className="font-heading text-2xl">{stayRoom.name}</h2>
          <p className="mt-2 text-sm">{original.property}</p>
          <dl className="my-5 text-sm">
            <Row label="Check-in" value={longDate(original.arrival)} />
            <Row label="Check-out" value={longDate(original.departure)} />
            <Row label="Guests" value={`${original.adults} adults${original.children ? `, ${original.children} children` : ""}`} />
            <Row label="Stay total" value={money(stayPrice.total)} strong />
          </dl>
          <p className="text-xs">Includes taxes, fees and selected add-ons.</p>
          {!(result === "cancelled" && step === "done") && <StayActions email={original.email} property={original.property} />}
        </aside>}
        </div>
      </main>
      {editorial && <footer className="border-t border-lake-forest/20"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-6 lg:px-12">
        <a href={`tel:${PROPERTY_CONTACT.phoneHref}`} className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">{PROPERTY_CONTACT.phoneDisplay}</a>
        <a href={PROPERTY_CONTACT.directionsUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 font-label text-[11px] uppercase tracking-[0.22em] underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">Directions to hotel <MapPinCircle /></a>
      </div></footer>}
    </div>
  );
}

/**
 * PROTOTYPE MOCK — replace in production with the property's phone number and
 * directions link from the Settings page (site settings variables).
 */
const PROPERTY_CONTACT = {
  phoneDisplay: "(845) 555-0123",
  phoneHref: "+18455550123",
  directionsUrl: "https://www.google.com/maps/search/?api=1&query=Urban+Cowboy+Lodge+Catskills",
};

/** Circled tour arrow, matching the photo journey's Back control. */
function ArrowCircle({ direction }: { direction: "left" | "right" }) {
  return <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-full border border-current"><span className={cn("block size-5 bg-current [mask:url('/assets/icons/ui/ui-arrow-up.svg')_center/contain_no-repeat]", direction === "left" ? "-rotate-90" : "rotate-90")} /></span>;
}

/** Map pin in the same circled treatment, used for the directions link. */
function MapPinCircle() {
  return <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-full border border-current"><span className="block size-4 bg-current [mask:url('/assets/icons/ui/ui-map-pin.svg')_center/contain_no-repeat]" /></span>;
}

/* ---------- stay actions (prototype: nothing is sent) ---------- */

function StayActions({ email, property }: { email: string; property: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState("");
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setWriting(false); setMessage("");
    setStatus(`Message sent to ${property}. Prototype — nothing was actually sent.`);
  };
  return (
    <div className="mt-6 flex flex-col gap-3 border-t border-lake-forest/30 pt-6">
      <Button type="button" variant="outline" onClick={() => { setWriting(false); setStatus(`Confirmation resent to ${email}. Prototype — no email was sent.`); }}>
        <span className="inline-flex items-center gap-2"><Mail className="size-4" aria-hidden="true" />Resend confirmation</span>
      </Button>
      {!writing && <Button type="button" variant="outline" onClick={() => { setStatus(null); setWriting(true); }}>Message the property</Button>}
      {writing && <form onSubmit={send} className="flex flex-col gap-2">
        <label htmlFor="property-message" className="text-sm">Message to {property}</label>
        <textarea id="property-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={4} className="checkout-field w-full p-3 text-sm" placeholder="Arrival time, special requests…" />
        <div className="flex gap-2">
          <Button type="submit" disabled={!message.trim()}>Send message</Button>
          <Button type="button" variant="transparent" onClick={() => setWriting(false)}>Cancel</Button>
        </div>
      </form>}
      <p role="status" aria-live="polite" className="text-xs">{status}</p>
    </div>
  );
}

/* ---------- shared bits ---------- */

function Heading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8">
      <p className={EYEBROW}>{eyebrow}</p>
      <h1 className="manage-heading mt-2 font-heading text-3xl font-bold uppercase tracking-tight sm:text-4xl">{title}</h1>
      {children ? <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-cowboy-umber/80">{children}</p> : null}
    </div>
  );
}

function Back({ onClick, children = "Go back" }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="mb-6 inline-flex items-center gap-2 font-label text-xs uppercase tracking-widest text-cowboy-umber/80 hover:text-cowboy-umber focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <ArrowCircle direction="left" /> {children}
    </button>
  );
}

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("manage-panel rounded-card border-2 border-alpine-linen bg-paper p-5 sm:p-6", className)}>{children}</section>;
}

function Row({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-1.5", strong && "border-t-2 border-alpine-linen pt-3 font-bold")}>
      <dt className="text-sm">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function PolicyNote({ r }: { r: Reservation }) {
  const free = insideFreeWindow(r.policy);
  return (
    <div className="manage-policy flex items-start gap-3 rounded-card bg-alpine-linen p-4 text-sm leading-relaxed">
      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-lake-forest" aria-hidden="true" />
      <div>
        <p className="font-bold">{r.policy.rateName} rate</p>
        <p>{r.policy.summary}</p>
        {r.policy.freeChangeDeadline ? (
          <p className="mt-1">
            {free ? "Free changes until " : "Free change window ended "}
            <strong>{deadlineLabel(r.policy.freeChangeDeadline)}</strong> (property time).
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- 1. find ---------- */

function Find({ editorial, onFound, onNeedsCode }: { editorial: boolean; onFound: (r: Reservation) => void; onNeedsCode: (r: Reservation) => void }) {
  const [mode, setMode] = useState<"confirmation" | "email">("confirmation");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!a.trim() || !b.trim()) return setError("Please fill in both fields.");
    const r = mode === "confirmation" ? findByConfirmation(a, b) : findByArrivalAndEmail(a, b);
    if (!r) return setError(mode === "confirmation"
      ? "We couldn't match that confirmation number and last name. Check your confirmation email, or find it with your email instead."
      : "We couldn't find a stay arriving that day for that email.");
    setError("");
    mode === "confirmation" ? onFound(r) : onNeedsCode(r);
  };

  const switchMode = (m: typeof mode) => { setMode(m); setA(""); setB(""); setError(""); };

  return (
    <div className={cn("manage-find", editorial && "grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] lg:gap-20")}>
      <div>
      <Heading eyebrow="Manage your stay" title="Find your reservation">
        {editorial ? "Pull up your reservation. We'll take it from here." : "Change your dates, room, guests or add-ons, update your details, or cancel. You'll see any cost before anything changes."}
      </Heading>
      {editorial && <div className="hidden space-y-5 border-t border-lake-forest/20 pt-6 lg:block"><p className="max-w-sm text-sm leading-relaxed">Adjust your dates, pick a different room, or add something to your stay. If you can't make it, you can cancel here too.</p><p className="flex max-w-sm gap-3 text-sm leading-relaxed"><ShieldCheck className="mt-1 size-5 shrink-0 text-lake-forest" aria-hidden="true" />Your reservation stays as it is until you review the terms and confirm.</p></div>}
      </div>
      <div className="min-w-0">
      <div role="tablist" aria-label="Find booking by" className="mb-6 grid grid-cols-2 rounded-full bg-alpine-linen p-1">
        {(["confirmation", "email"] as const).map((m) => (
          <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => switchMode(m)}
            className={cn("rounded-full px-4 py-2.5 font-label text-xs uppercase tracking-widest transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              mode === m ? "bg-cowboy-umber text-paper" : "text-cowboy-umber hover:bg-paper")}>
            {m === "confirmation" ? "Confirmation number" : "No confirmation number"}
          </button>
        ))}
      </div>
      <Panel>
        <form onSubmit={submit} noValidate className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="f-a" className={LABEL}>{mode === "confirmation" ? "Confirmation number" : "Arrival date"}</label>
              <input id="f-a" className="checkout-field" type={mode === "email" ? "date" : "text"} value={a} onChange={(e) => setA(e.target.value)}
                placeholder={mode === "confirmation" ? "UC-00000" : undefined} autoComplete="off" aria-describedby={error ? "f-err" : undefined} />
            </div>
            <div>
              <label htmlFor="f-b" className={LABEL}>{mode === "confirmation" ? "Last name" : "Email used to book"}</label>
              <input id="f-b" className="checkout-field" type={mode === "email" ? "email" : "text"} value={b} onChange={(e) => setB(e.target.value)}
                autoComplete={mode === "email" ? "email" : "family-name"} aria-describedby={error ? "f-err" : undefined} />
            </div>
          </div>
          {mode === "email" ? (
            <p className="flex items-start gap-2 text-sm text-cowboy-umber/80"><Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> We'll email a 6-digit code to confirm it's you.</p>
          ) : null}
          {error ? <p id="f-err" role="alert" className="text-sm font-medium text-error">{error}</p> : null}
          <Button type="submit" colorScheme={editorial ? "lake-forest" : "cowboy-umber"} size="large" className="w-full" icon={<ArrowRight className="size-5" aria-hidden="true" />}>{mode === "confirmation" ? "Find reservation" : "Send code"}</Button>
        </form>
      </Panel>
      <details className="mt-6 text-sm text-cowboy-umber/80">
        <summary className="cursor-pointer font-label text-xs uppercase tracking-widest">Prototype test bookings</summary>
        <ul className="mt-3 space-y-1">
          <li><strong>UC-48213</strong> / Rivera — flexible rate, inside free window</li>
          <li><strong>UC-51907</strong> / Okafor — non-refundable, some changes locked</li>
          <li>No-number path: 2026-12-24 + maya.rivera@example.com, code {SAMPLE_CODE}</li>
        </ul>
      </details>
      </div>
    </div>
  );
}

/* ---------- 2. verify ---------- */

function Verify({ email, onBack, onVerified }: { email: string; onBack: () => void; onVerified: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [resent, setResent] = useState(false);
  const masked = email.replace(/^(.).*(@.*)$/, "$1•••$2");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code === SAMPLE_CODE) return onVerified();
    setError("That code doesn't match. Check the latest email from us, or send a new code.");
  };

  return (
    <>
      <Back onClick={onBack} />
      <Heading eyebrow="Verify it's you" title="Check your email">We sent a 6-digit code to <strong>{masked}</strong>. It works for 15 minutes.</Heading>
      <Panel>
        <form onSubmit={submit} className="space-y-5">
          <label htmlFor="otp" className={LABEL}>Verification code</label>
          <InputOTP id="otp" maxLength={6} value={code} onChange={(v) => { setCode(v); setError(""); }} aria-describedby={error ? "otp-err" : undefined}>
            <InputOTPGroup>
              {Array.from({ length: 6 }, (_, i) => <InputOTPSlot key={i} index={i} className="h-12 w-11 text-lg" />)}
            </InputOTPGroup>
          </InputOTP>
          {error ? <p id="otp-err" role="alert" className="text-sm font-medium text-error">{error}</p> : null}
          <button type="submit" disabled={code.length < 6} className={CTA}>Verify <ArrowRight className="h-5 w-5" aria-hidden="true" /></button>
          <p className="text-sm" aria-live="polite">
            {resent ? "A new code is on its way." : (
              <button type="button" onClick={() => setResent(true)} className="underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Didn't get it? Send a new code</button>
            )}
          </p>
        </form>
      </Panel>
    </>
  );
}

/* ---------- 3. overview ---------- */

function Overview({ r, onEdit, onCancel, onExit }: { r: Reservation; onEdit: (s: Section) => void; onCancel: () => void; onExit: () => void }) {
  const price = priceStay(r);
  const room = ROOMS.find((x) => x.id === r.roomId);
  if (!room) return null;
  const locked = (s: Section) => (r.policy.locked as string[]).includes(s);
  const actions: { id: Section; label: string; value: string; icon: typeof CalendarDays }[] = [
    { id: "dates", label: "Dates", value: `${longDate(r.arrival)} – ${longDate(r.departure)}`, icon: CalendarDays },
    { id: "room", label: "Room", value: room.name, icon: BedDouble },
    { id: "guests", label: "Guests", value: `${r.adults} adults${r.children ? `, ${r.children} child` : ""}`, icon: Users },
    { id: "addons", label: "Add-ons", value: r.addOnIds.map((id) => ADD_ONS.find((a) => a.id === id)?.name).join(", ") || "None", icon: Sparkles },
    { id: "details", label: "Guest details", value: `${r.firstName} ${r.lastName} · ${r.email}`, icon: UserRound },
  ];

  return (
    <>
      <Back onClick={onExit} />
      <Heading eyebrow={`Confirmation ${r.confirmation}`} title={`Welcome back, ${r.firstName}`}>{r.property} · {price.nights} nights</Heading>
      <div className="manage-overview-photo mb-6 overflow-hidden rounded-card">
        <img src={room.photo} alt={room.name} className="aspect-[16/7] w-full object-cover" />
      </div>
      <Panel className="p-0 sm:p-0">
        <ul className="manage-overview-list divide-y-2 divide-alpine-linen">
          {actions.map(({ id, label, value, icon: Icon }) => (
            <li key={id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
              <Icon className="h-5 w-5 shrink-0 text-copper" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-label text-xs uppercase tracking-widest">{label}</p>
                <p className="truncate">{value}</p>
              </div>
              {locked(id) ? (
                <span className="inline-flex items-center gap-1.5 text-sm text-cowboy-umber/70" title="Not changeable on this rate">
                  <Lock className="h-4 w-4" aria-hidden="true" /> Fixed by rate
                </span>
              ) : (
                <button type="button" onClick={() => onEdit(id)} aria-label={`Change ${label.toLowerCase()}`}
                  className="rounded-full border-2 border-cowboy-umber px-4 py-1.5 font-label text-xs uppercase tracking-widest hover:bg-alpine-linen focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Change</button>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="mt-6">
        <dl>
          <Row label={`${room.name} × ${price.nights} nights`} value={money(price.room)} />
          <Row label="Add-ons" value={money(price.addOns)} />
          <Row label="Taxes & fees" value={money(price.taxes)} />
          <Row label="Total" value={money(price.total)} strong />
        </dl>
      </Panel>
      <div className="mt-6"><PolicyNote r={r} /></div>
      <div className="mt-8 flex justify-center">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 font-label text-xs uppercase tracking-widest text-error underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <XCircle className="h-4 w-4" aria-hidden="true" /> Cancel reservation
        </button>
      </div>
    </>
  );
}

/* ---------- 4. edit ---------- */

function Edit({ section, original, draft, setDraft, onBack, onNext }: {
  section: Section; original: Reservation; draft: Reservation; setDraft: (r: Reservation) => void; onBack: () => void; onNext: () => void;
}) {
  const set = (patch: Partial<Reservation>) => setDraft({ ...draft, ...patch });
  const room = ROOMS.find((x) => x.id === draft.roomId);
  if (!room) return null;
  const guests = draft.adults + draft.children;
  const invalid =
    nightsBetween(draft.arrival, draft.departure) < 1 ? "Check-out must be after check-in." :
    guests > room.maxGuests ? `${room.name} sleeps up to ${room.maxGuests}. Choose a larger room or fewer guests.` :
    section === "details" && (!draft.firstName.trim() || !draft.lastName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) ? "Name and a valid email are required." :
    "";
  const changed = JSON.stringify(original) !== JSON.stringify(draft);
  const titles: Record<Section, string> = { dates: "Change dates", room: "Change room", guests: "Change guests", addons: "Change add-ons", details: "Update guest details" };
  const delta = priceStay(draft).total - priceStay(original).total;

  return (
    <>
      <Back onClick={onBack} />
      <Heading eyebrow={`Confirmation ${original.confirmation}`} title={titles[section]} />
      <Panel className="space-y-5">
        {section === "dates" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="e-in" className={LABEL}>Check-in</label>
              <input id="e-in" type="date" min={PROTOTYPE_NOW.slice(0, 10)} className="checkout-field" value={draft.arrival} onChange={(e) => set({ arrival: e.target.value })} /></div>
            <div><label htmlFor="e-out" className={LABEL}>Check-out</label>
              <input id="e-out" type="date" min={draft.arrival} className="checkout-field" value={draft.departure} onChange={(e) => set({ departure: e.target.value })} /></div>
          </div>
        )}
        {section === "room" && (
          <fieldset className="space-y-3">
            <legend className={LABEL}>Choose a room</legend>
            {ROOMS.map((x) => {
              const fits = guests <= x.maxGuests;
              return (
                <label key={x.id} className={cn("flex cursor-pointer items-center gap-4 rounded-card border-2 p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  draft.roomId === x.id ? "border-cowboy-umber bg-alpine-linen" : "border-alpine-linen", !fits && "cursor-not-allowed opacity-50")}>
                  <input type="radio" name="room" className="sr-only" checked={draft.roomId === x.id} disabled={!fits} onChange={() => set({ roomId: x.id })} />
                  <img src={x.photo} alt="" className="h-16 w-24 shrink-0 rounded-control object-cover" />
                  <span className="flex-1"><span className="block font-bold">{x.name}</span><span className="text-sm">Sleeps {x.maxGuests}{!fits ? " · too small for your group" : ""}</span></span>
                  <span className="tabular-nums">{money(x.nightly)}<span className="text-sm"> /night</span></span>
                </label>
              );
            })}
          </fieldset>
        )}
        {section === "guests" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Stepper label="Adults" value={draft.adults} min={1} max={6} onChange={(v) => set({ adults: v })} />
            <Stepper label="Children" value={draft.children} min={0} max={4} onChange={(v) => set({ children: v })} />
          </div>
        )}
        {section === "addons" && (
          <fieldset className="space-y-3">
            <legend className={LABEL}>Add-ons</legend>
            {ADD_ONS.map((a) => {
              const on = draft.addOnIds.includes(a.id);
              return (
                <label key={a.id} className={cn("flex cursor-pointer items-center gap-3 rounded-card border-2 p-4", on ? "border-cowboy-umber bg-alpine-linen" : "border-alpine-linen")}>
                  <input type="checkbox" className="h-5 w-5 accent-accent" checked={on}
                    onChange={() => set({ addOnIds: on ? draft.addOnIds.filter((x) => x !== a.id) : [...draft.addOnIds, a.id] })} />
                  <span className="flex-1">{a.name}</span>
                  <span className="tabular-nums">{money(a.price)}<span className="text-sm"> /{a.unit}</span></span>
                </label>
              );
            })}
          </fieldset>
        )}
        {section === "details" && (
          <div className="grid gap-4 sm:grid-cols-2">
            {([["firstName", "First name", "given-name"], ["lastName", "Last name", "family-name"], ["email", "Email", "email"], ["phone", "Phone", "tel"]] as const).map(([k, l, ac]) => (
              <div key={k}><label htmlFor={`d-${k}`} className={LABEL}>{l}</label>
                <input id={`d-${k}`} className="checkout-field" autoComplete={ac} value={draft[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Reservation>)} /></div>
            ))}
          </div>
        )}
        {invalid ? <p role="alert" className="text-sm font-medium text-error">{invalid}</p> : null}
      </Panel>
      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm" aria-live="polite">
          {changed && !invalid ? <>New total <strong className="tabular-nums">{money(priceStay(draft).total)}</strong> ({delta >= 0 ? "+" : "−"}{money(Math.abs(delta))})</> : "Make a change to see the new total."}
        </p>
        <button type="button" className={cn(CTA, "sm:w-auto")} disabled={!changed || !!invalid} onClick={onNext}>Review change <ArrowRight className="h-5 w-5" aria-hidden="true" /></button>
      </div>
    </>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const btn = "h-11 w-11 rounded-full border-2 border-cowboy-umber text-lg hover:bg-alpine-linen disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="flex items-center justify-between rounded-card border-2 border-alpine-linen p-4" role="group" aria-label={label}>
      <span className="font-label text-sm uppercase tracking-widest">{label}</span>
      <div className="flex items-center gap-3">
        <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label.toLowerCase()}`}>−</button>
        <span className="w-6 text-center tabular-nums" aria-live="polite">{value}</span>
        <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label.toLowerCase()}`}>+</button>
      </div>
    </div>
  );
}

/* ---------- 5. review ---------- */

function Review({ original, draft, onBack, onConfirm }: { original: Reservation; draft: Reservation; onBack: () => void; onConfirm: () => void }) {
  const before = priceStay(original);
  const after = priceStay(draft);
  const fee = modificationFee(original);
  const due = Math.round((after.total - before.total + fee) * 100) / 100;
  const [agree, setAgree] = useState(false);

  return (
    <>
      <Back onClick={onBack} />
      <Heading eyebrow={`Confirmation ${original.confirmation}`} title="Review your change">Nothing changes until you confirm.</Heading>
      <div className="grid gap-4 sm:grid-cols-2">
        <Summary title="Current" r={original} />
        <Summary title="New" r={draft} highlight />
      </div>
      <Panel className="mt-6">
        <dl>
          <Row label="Current total" value={money(before.total)} />
          <Row label="New total" value={money(after.total)} />
          <Row label={fee ? "Late change fee (per rate policy)" : "Change fee"} value={fee ? money(fee) : "Free"} />
          <Row label={due >= 0 ? "Due now" : "Refund to original card"} value={money(Math.abs(due))} strong />
        </dl>
      </Panel>
      <div className="mt-6"><PolicyNote r={draft} /></div>
      <label className="mt-6 flex cursor-pointer items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        I understand the new total and the rate policy above.
      </label>
      <button type="button" className={cn(CTA, "mt-6")} disabled={!agree} onClick={onConfirm}>
        {due > 0 ? `Confirm and pay ${money(due)}` : "Confirm change"} <ArrowRight className="h-5 w-5" aria-hidden="true" />
      </button>
    </>
  );
}

function Summary({ title, r, highlight }: { title: string; r: Reservation; highlight?: boolean }) {
  const room = ROOMS.find((x) => x.id === r.roomId);
  if (!room) return null;
  return (
    <Panel className={cn(highlight && "border-cowboy-umber")}>
      <p className={EYEBROW}>{title}</p>
      <ul className="mt-3 space-y-1 text-sm">
        <li>{longDate(r.arrival)} – {longDate(r.departure)}</li>
        <li>{room.name}</li>
        <li>{r.adults} adults{r.children ? `, ${r.children} child` : ""}</li>
        <li>{r.addOnIds.map((id) => ADD_ONS.find((a) => a.id === id)?.name).join(", ") || "No add-ons"}</li>
        <li>{r.firstName} {r.lastName} · {r.email}</li>
      </ul>
    </Panel>
  );
}

/* ---------- 6. cancel ---------- */

function Cancel({ r, onBack, onConfirm }: { r: Reservation; onBack: () => void; onConfirm: () => void }) {
  const price = priceStay(r);
  const fee = cancellationFee(r);
  const refund = Math.round((price.total - fee) * 100) / 100;
  const [reason, setReason] = useState("");
  const [agree, setAgree] = useState(false);
  const reasons = useMemo(() => ["Plans changed", "Found other accommodation", "Travel disruption", "Prefer not to say"], []);

  return (
    <>
      <Back onClick={onBack} />
      <Heading eyebrow={`Confirmation ${r.confirmation}`} title="Cancel reservation">
        {longDate(r.arrival)} – {longDate(r.departure)} at {r.property}.
        {r.policy.locked.includes("dates") ? null : " If you just need different dates, changing them may cost less than cancelling."}
      </Heading>
      <Panel>
        <dl>
          <Row label="Stay total" value={money(price.total)} />
          <Row label="Cancellation fee (per rate policy)" value={fee ? money(fee) : "Free"} />
          <Row label="Refund to original card" value={money(refund)} strong />
        </dl>
        <p className="mt-3 text-sm text-cowboy-umber/80">Refunds usually reach your card in 5–10 business days.</p>
      </Panel>
      <div className="mt-6"><PolicyNote r={r} /></div>
      <fieldset className="mt-6">
        <legend className={LABEL}>Reason (optional)</legend>
        <div className="flex flex-wrap gap-2">
          {reasons.map((x) => (
            <button key={x} type="button" aria-pressed={reason === x} onClick={() => setReason(reason === x ? "" : x)}
              className={cn("rounded-full border-2 px-4 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", reason === x ? "border-cowboy-umber bg-alpine-linen" : "border-alpine-linen")}>{x}</button>
          ))}
        </div>
      </fieldset>
      <label className="mt-6 flex cursor-pointer items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        {fee ? `I understand I'll be charged ${money(fee)} and this can't be undone.` : "I understand this can't be undone."}
      </label>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <button type="button" className={GHOST} onClick={onBack}>Keep reservation</button>
        <button type="button" disabled={!agree} onClick={onConfirm}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-destructive px-6 py-3.5 font-label text-sm uppercase tracking-widest text-destructive-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Cancel reservation
        </button>
      </div>
    </>
  );
}

/* ---------- 7. done ---------- */

function Done({ r, kind, onManage, onExit }: { r: Reservation; kind: "modified" | "cancelled"; onManage: () => void; onExit: () => void }) {
  return (
    <div className="text-center">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-alpine-linen">
        <Check className="h-8 w-8 text-lake-forest" aria-hidden="true" />
      </div>
      <p className={EYEBROW}>Confirmation {r.confirmation}</p>
      <h1 className="mt-2 font-heading text-3xl font-bold uppercase tracking-tight sm:text-4xl" tabIndex={-1}>
        {kind === "cancelled" ? "Your reservation is cancelled" : "Your stay is updated"}
      </h1>
      <p className="mx-auto mt-3 max-w-[52ch] leading-relaxed">
        {kind === "cancelled"
          ? <>We've emailed confirmation to <strong>{r.email}</strong>. We hope to host you another time.</>
          : <>We've emailed your updated confirmation to <strong>{r.email}</strong>. See you {longDate(r.arrival)}.</>}
      </p>
      <div className="mx-auto mt-8 flex max-w-md flex-col gap-3">
        {kind === "modified" ? <button type="button" className={CTA} onClick={onManage}>View reservation</button> : <a href="/" className={CTA}>Book a new stay</a>}
        <button type="button" className={GHOST} onClick={onExit}>Done</button>
      </div>
    </div>
  );
}
