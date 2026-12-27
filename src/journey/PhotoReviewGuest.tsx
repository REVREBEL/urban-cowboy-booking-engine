/**
 * Photo Engine's original split-image Review screen with real booking totals
 * and the production guest form. It does not create a reservation: the
 * canonical Payment step handles payment confirmation and Mews operations.
 */
import { SmartImage } from "@components/global";
import { lazy, Suspense, useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { useBooking } from "../state/booking";
import { EMAIL_RE, money } from "../lib/format";
import { getLang } from "../lib/lang";
import { toPhotoTourRoom } from "../data/photoTourRooms";
import { photoGalleryForRoom } from "../data/photoGalleries";
import { Button } from "../components/ui/Button";

const PhoneInput = lazy(() => import("../components/forms/phone-input").then(module => ({ default: module.PhoneInput })));
const label = "font-label text-[11px] uppercase tracking-[0.22em]";
function Row({ title, value, onEdit }: { title: string; value: string; onEdit: () => void }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] gap-3 py-3 text-sm">
      <dt className="text-foreground/70">{title}</dt>
      <dd className="min-w-0">{value}</dd>
      <Button type="button" onClick={onEdit} variant="transparent" colorScheme="lake-forest" size="xsmall" className="underline underline-offset-4" style={{padding:0}}>Edit</Button>
    </div>
  );
}
function Field({ id, title, error, children }: { id: string; title: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="mb-1.5 block font-label text-xs uppercase tracking-widest text-foreground" htmlFor={id}>{title}</label>
      {children}
      {error && <p className="mt-1 text-xs text-error" role="alert" id={`${id}-error`}>{error}</p>}
    </div>
  );
}
const input = "checkout-field w-full rounded-xl border border-foreground/20 bg-white px-4 py-3 text-foreground focus-visible:outline-2 focus-visible:outline-alpine-linen";

export function PhotoReviewGuest() {
  const booking = useBooking();
  const room = booking.selectedRoom;
  const rate = booking.selectedRate;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phoneValid, setPhoneValid] = useState(true);
  if (!room || !rate) return null;
  const photo = toPhotoTourRoom(room, booking.imageBaseUrl, photoGalleryForRoom(room.roomTypeId));
  const image = photo.images[0];
  const { guest, setGuest } = booking;
  const total = booking.grandTotal;
  const dateText = `${booking.checkIn} → ${booking.checkOut} · ${booking.nightsCount} nights`;

  function submit(event: FormEvent) {
    event.preventDefault();
    const failures: Record<string, string> = {};
    if (!guest.firstName.trim()) failures.firstName = "Enter your first name";
    if (!guest.lastName.trim()) failures.lastName = "Enter your last name";
    if (!EMAIL_RE.test(guest.email.trim())) failures.email = "Enter a valid email address";
    if (!guest.telephone.trim() || !phoneValid) failures.telephone = "Enter a valid phone number";
    setErrors(failures);
    if (Object.keys(failures).length) return;
    booking.goTo("payment");
  }

  return (
    <section className="grid min-h-dvh items-start bg-smoke text-paper lg:grid-cols-[1.1fr_1fr]" data-photo-review-step>
      <div className="lg:sticky lg:top-0">
        {image && (
          <figure className="relative w-full lg:h-dvh">
            <SmartImage sizes="(max-width: 1024px) 100vw, 50vw" src={image} alt={room.name} fetchPriority="high" className="block h-auto w-full lg:h-full lg:object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-smoke to-transparent p-6 pt-24 sm:p-8 sm:pt-32">
              <p className={`${label} text-paper/80`}>{photo.building}</p>
              <h1 className="text-balance font-heading text-4xl leading-none sm:text-5xl">{room.name}</h1>
            </div>
          </figure>
        )}
      </div>
      <div className="min-h-dvh bg-paper px-5 pb-16 pt-24 text-foreground sm:px-8">
        <p className={`${label} text-alpine-linen`}>05 — Your stay</p>
        <h2 className="mt-3 font-heading text-4xl leading-none">Review & guest details</h2>
        <dl className="mt-6 divide-y divide-alpine-linen">
          <Row title="Dates" value={dateText} onEdit={() => booking.goTo("dates")} />
          <Row title="Guests" value={String(booking.adults + booking.children + booking.infants)} onEdit={() => booking.goTo("dates")} />
          <Row title="Room" value={room.name} onEdit={() => booking.goTo("results")} />
          <Row title="Rate" value={rate.name} onEdit={() => booking.goTo("rates")} />
        </dl>
        <div className="mt-6 space-y-2 border-t-2 border-foreground pt-4 text-sm tabular-nums">
          <div className="flex justify-between gap-3"><span>Room</span><span>{money(rate.totalGross, booking.currency)}</span></div>
          {booking.selectedProducts.map(product => (
            <div className="flex justify-between gap-3" key={product.id}>
              <span>{product.name}</span><span>Included in extras total</span>
            </div>
          ))}
          {booking.selectedProducts.length > 0 && (
            <div className="flex justify-between gap-3"><span>Extras</span><span>{money(booking.productsTotal, booking.currency)}</span></div>
          )}
          {booking.totalTax != null && (
            <div className="flex justify-between gap-3 text-foreground/70"><span>Tax included in total</span><span>{money(booking.totalTax, booking.currency)}</span></div>
          )}
          <div className="flex items-baseline justify-between gap-4 border-t border-alpine-linen pt-3">
            <span className="font-bold">{booking.quote ? "Total" : "Estimated total"}</span>
            <span className="font-heading text-3xl">{money(total, booking.currency)}</span>
          </div>
        </div>
        <Button type="button" onClick={() => booking.goTo("extras")} variant="transparent" colorScheme="lake-forest" size="xsmall" className="mt-3 underline underline-offset-4" style={{padding:0}}>Edit extras</Button>
        <form onSubmit={submit} className="mt-9 space-y-5" noValidate>
          <h3 className="font-heading text-2xl leading-none">Who should we expect?</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="photo-first-name" title="First name" error={errors.firstName}>
              <input className={input} id="photo-first-name" autoComplete="given-name" value={guest.firstName} required aria-invalid={!!errors.firstName} onChange={e => setGuest({ firstName: e.target.value })} />
            </Field>
            <Field id="photo-last-name" title="Last name" error={errors.lastName}>
              <input className={input} id="photo-last-name" autoComplete="family-name" value={guest.lastName} required aria-invalid={!!errors.lastName} onChange={e => setGuest({ lastName: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="photo-email" title="Email address" error={errors.email}>
              <input className={input} id="photo-email" type="email" autoComplete="email" value={guest.email} required aria-invalid={!!errors.email} onChange={e => setGuest({ email: e.target.value })} />
            </Field>
            <Field id="photo-phone" title="Telephone" error={errors.telephone}>
              <div className="checkout-phone-shell text-foreground">
                <Suspense fallback={<div className={input}>Loading telephone field…</div>}>
                  <PhoneInput id="photo-phone" name="telephone" required invalid={!!errors.telephone}
                    ariaDescribedBy={errors.telephone ? "photo-phone-error" : undefined}
                    value={guest.telephone} defaultCountry={getLang() === "fr" ? "CA" : "US"}
                    onChange={(value, valid) => { setGuest({ telephone: value }); setPhoneValid(valid); }} />
                </Suspense>
              </div>
            </Field>
          </div>
          <Field id="photo-notes" title="Anything we should know?">
            <textarea className={input + " min-h-24 resize-y"} id="photo-notes" value={guest.notes} onChange={e => setGuest({ notes: e.target.value })} />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 text-sm text-foreground/75">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-alpine-linen"
              checked={guest.sendMarketingEmails} onChange={e => setGuest({ sendMarketingEmails: e.target.checked })} />
            <span>I'd like occasional updates and special offers from Urban Cowboy.</span>
          </label>
          <p className="flex items-start gap-2 text-xs text-foreground/70">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            Next, review payment and reservation conditions before confirming.
          </p>
          <Button type="submit" variant="filled" colorScheme="alpine-linen" size="small" icon={<span className="block size-4 rotate-90 bg-current mask-[url('/assets/icons/ui/ui-arrow-up.svg')] mask-contain mask-center mask-no-repeat" aria-hidden="true" />} className="w-full whitespace-nowrap rounded-full uppercase tracking-[0.2em]">
            Continue to payment review
          </Button>
        </form>
      </div>
    </section>
  );
}
