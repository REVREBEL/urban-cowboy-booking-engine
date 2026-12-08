"use client";
import { useState } from "react";
import { BookingButton } from "./button";
import { BookingCard } from "./card";
import { BookingPill } from "./pill";
export function ComponentPlayground() {
  const [variant, setVariant] = useState<"filled" | "outline" | "transparent">(
    "filled",
  );
  const [tone, setTone] = useState<
    "lake-forest" | "copper" | "oxblood" | "oxidized-teal" | "paper"
  >("lake-forest");
  const [size, setSize] = useState<"small" | "default" | "large">("default");
  return (
    <div className="not-prose my-6 space-y-5 rounded-2xl border p-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">
          Variant
          <select
            className="rounded-lg border bg-fd-background p-2"
            value={variant}
            onChange={(e) => setVariant(e.target.value as typeof variant)}
          >
            <option>filled</option>
            <option>outline</option>
            <option>transparent</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Color
          <select
            className="rounded-lg border bg-fd-background p-2"
            value={tone}
            onChange={(e) => setTone(e.target.value as typeof tone)}
          >
            {["lake-forest", "copper", "oxblood", "oxidized-teal", "paper"].map(
              (x) => (
                <option key={x}>{x}</option>
              ),
            )}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Size
          <select
            className="rounded-lg border bg-fd-background p-2"
            value={size}
            onChange={(e) => setSize(e.target.value as typeof size)}
          >
            <option>small</option>
            <option>default</option>
            <option>large</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-4 rounded-xl bg-[#ebe8e0] p-6">
        <BookingButton variant={variant} tone={tone} size={size}>
          Book your stay
        </BookingButton>
        <BookingPill>Available</BookingPill>
        <BookingPill tone="copper" variant="outline">
          Best rate
        </BookingPill>
      </div>
      <BookingCard>
        <p className="text-xs font-semibold uppercase tracking-widest text-[#9a5636]">
          Live component example
        </p>
        <h3 className="mt-2 font-serif text-2xl text-[#0e301a]">
          The Catskills, your way.
        </h3>
        <p className="mt-2 text-sm">
          A real React composition, styled with the Urban Cowboy palette.
        </p>
        <div className="mt-4">
          <BookingButton tone="copper" size="small">
            Explore rooms
          </BookingButton>
        </div>
      </BookingCard>
    </div>
  );
}
