"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { Check, ChevronLeft, Eye, EyeOff, MapPin, ShoppingBag, Store } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { OrderBaggy } from "@/components/mascots/placements";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { Artifact } from "@/components/artifacts/artifact";
import { StatePanel } from "@/components/ui/state-panel";
import type { Order, OrderStatus, PickupAssistance } from "@/lib/client/order-types";
import { DEMO_CAMPUS } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { NoticeBox } from "./checkout-view";
import { ShareBreakdown } from "./share-breakdown";
import { useOrder, useOrderList } from "./use-orders";

const STATUS_COPY: Record<OrderStatus, string> = {
  CONFIRMED: "Order placed",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "On the way to the hub",
  AT_HUB: "Ready at the hub",
  COMPLETED: "Collected",
};

function clock(iso: string | null) {
  return iso ? new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : null;
}

function useRestaurantName(restaurantId: string) {
  const { catalog } = useMarketplace();
  return (catalog.status === "ready" && catalog.restaurantsById.get(restaurantId)?.name) || "Restaurant";
}

// ---------------------------------------------------------------------------

export function OrdersView() {
  return (
    <RequireHub fallback={<ListSkeleton />}>{() => <OrderHistory />}</RequireHub>
  );
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading orders" className="space-y-3 motion-safe:animate-pulse">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="h-20 rounded-2xl bg-surface" />
      ))}
    </div>
  );
}

function OrderHistory() {
  const list = useOrderList();
  const header = (
    <header className="mb-8">
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        Orders
        {list.adapter?.kind === "demo" ? <DemoBadge label="Simulated orders" /> : null}
      </h1>
      <p className="mt-2 flex flex-wrap gap-x-5 text-[15px]">
        <Link href="/zero-wait" className="inline-flex h-11 items-center font-medium underline underline-offset-4 hover:text-secondary">
          Scheduled pickups
        </Link>
        <Link href="/routines" className="inline-flex h-11 items-center font-medium underline underline-offset-4 hover:text-secondary">
          Routines
        </Link>
      </p>
    </header>
  );
  if (!list.data) {
    return (
      <div>
        {header}
        {list.loadError ? (
          <StatePanel tone="error" title="Couldn't load your orders" body={list.loadError.message} action={{ label: "Try again", onClick: list.retry }} />
        ) : (
          <ListSkeleton />
        )}
      </div>
    );
  }
  if (list.data.length === 0) {
    return (
      <div>
        {header}
        <StatePanel
          title="Your orders will appear here after checkout."
          artifact="food-container"
          body="Join a pool, and when it locks you'll confirm your share and pay."
          action={{ label: "Explore food", href: "/explore" }}
          secondary={{ label: "See pools", href: "/pools" }}
        />
      </div>
    );
  }
  return (
    <div>
      {header}
      <ul className="max-w-3xl divide-y divide-border border-y border-border">
        {list.data.map((o) => (
          <li key={o.id}>
            <OrderRow id={o.id} restaurantId={o.restaurantId} status={o.status} createdAt={o.createdAt} totalPaise={o.totalPaise} participants={o.participants} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function OrderRow(props: { id: string; restaurantId: string; status: OrderStatus; createdAt: string; totalPaise: number; participants: number }) {
  const name = useRestaurantName(props.restaurantId);
  const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(
    new Date(props.createdAt),
  );
  return (
    <Link href={`/orders/${props.id}`} className="flex items-center gap-4 py-4 hover:bg-elevated sm:px-2">
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface">
        <ShoppingBag className="size-5 text-secondary" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{name}</span>
        <span className="block text-sm text-secondary">
          {date} · pool of {props.participants}
        </span>
      </span>
      <span className="text-right">
        <span className="block font-semibold tabular-nums">{formatRupees(props.totalPaise)}</span>
        <span className="block text-sm text-secondary">{STATUS_COPY[props.status]}</span>
      </span>
    </Link>
  );
}

// ---------------------------------------------------------------------------

export function OrderView({ id }: { id: string }) {
  return <RequireHub fallback={<OrderSkeleton />}>{() => <OrderPage id={id} />}</RequireHub>;
}

export function OrderSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading order" className="motion-safe:animate-pulse">
      <div className="h-10 w-64 rounded-lg bg-surface" />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="h-80 rounded-3xl bg-surface" />
        <div className="h-80 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

function OrderPage({ id }: { id: string }) {
  const order = useOrder(id);
  const o = order.data;
  const restaurant = useRestaurantName(o?.restaurantId ?? "");

  if (!o) {
    if (order.loadError) {
      return (
        <StatePanel
          tone={order.loadError.code === "unknown_order" ? "neutral" : "error"}
          headingLevel={1}
          title={order.loadError.code === "unknown_order" ? "This order isn't available" : "Couldn't load this order"}
          body={order.loadError.message}
          action={order.loadError.code === "unknown_order" ? { label: "Your orders", href: "/orders" } : { label: "Try again", onClick: order.retry }}
        />
      );
    }
    return <OrderSkeleton />;
  }

  const simulated = order.adapter?.kind === "demo";

  return (
    <div>
      <Link href="/orders" className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-[15px] text-secondary hover:text-foreground">
        <ChevronLeft aria-hidden="true" className="size-4" />
        Orders
      </Link>
      <header className="mt-2">
        <p className="flex flex-wrap items-center gap-2 text-sm text-secondary">
          {restaurant} · pool of {o.participants}
          <DemoBadge label={simulated ? "Simulated order" : "Simulated delivery"} />
        </p>
        <h1 aria-live="polite" className="mt-1.5 text-3xl font-semibold tracking-tight sm:text-4xl">
          {STATUS_COPY[o.status]}
        </h1>
        {o.status !== "COMPLETED" && o.status !== "AT_HUB" && o.estimatedArrival ? (
          <p className="mt-1 text-[15px] text-secondary">Estimated at {o.hub.name} by {clock(o.estimatedArrival)}</p>
        ) : null}
        <OrderBaggy orderId={o.id} status={o.status} className="mt-3" />
      </header>

      {order.reconnecting ? (
        <p role="status" className="mt-5 rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
          Reconnecting. Showing the last status we loaded.
        </p>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
        <div className="space-y-6">
          <PickupCard order={o} />
          <Assistance order={o} pending={order.pending === "pickup"} onSave={order.setPickup} />
        </div>
        <div className="space-y-6">
          <Tracking order={o} restaurant={restaurant} />
          <Adjustments order={o} pending={order.pending === "acknowledge"} onAcknowledge={order.acknowledge} />
          {o.status === "AT_HUB" ? <Handoff order={o} pending={order.pending === "collect"} onCollect={order.collect} /> : null}
          <NoticeBox notice={order.notice} />
          <section aria-labelledby="payment-title" className="rounded-2xl border border-border p-5 sm:p-6">
            <h2 id="payment-title" className="text-lg font-semibold tracking-tight">
              Your payment
            </h2>
            <p className="mt-1 text-sm text-secondary">
              Paid {formatRupees(o.myShare.totalPaise)} · simulated, reference {o.paymentReference} · quote v{o.quoteVersion}
            </p>
            <div className="mt-4">
              <ShareBreakdown share={o.myShare} splitMode={o.splitMode} participants={o.participants} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Hub first, then bag tag, then the private code. */
/** Items the restaurant removed after payment. The student confirms before collecting. */
function Adjustments({ order: o, pending, onAcknowledge }: { order: Order; pending: boolean; onAcknowledge: () => Promise<boolean> }) {
  if (o.adjustments.length === 0) return null;
  const unseen = o.adjustments.some((a) => !a.acknowledged);
  return (
    <section aria-labelledby="adjustments-title" className={`rounded-2xl border p-5 sm:p-6 ${unseen ? "border-warning" : "border-border"}`}>
      <h2 id="adjustments-title" className="text-lg font-semibold tracking-tight">
        {o.adjustments.length === 1 ? "An item was removed" : "Items were removed"}
      </h2>
      <p className="mt-1 text-[15px] text-secondary">
        The restaurant ran out after you paid. Your total only goes down. Refunds are simulated.
      </p>
      <ul className="mt-4 divide-y divide-border">
        {o.adjustments.map((a) => (
          <li key={`${a.itemId}-${a.createdAt}`} className="flex justify-between gap-4 py-2 text-[15px]">
            <span>{a.name}</span>
            <span className="tabular-nums">−{formatRupees(a.refundPaise)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between gap-4 border-t border-border pt-3 font-semibold tabular-nums">
        <span>Refunded</span>
        <span>{formatRupees(o.refundedPaise)}</span>
      </p>
      {unseen ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => void onAcknowledge()}
          className="mt-4 inline-flex h-11 items-center rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background transition-colors hover:bg-foreground/85 disabled:cursor-wait disabled:opacity-60"
        >
          {pending ? "Saving…" : "OK, I've seen this"}
        </button>
      ) : (
        <p className="mt-3 text-sm text-secondary">You confirmed this change.</p>
      )}
    </section>
  );
}

function PickupCard({ order: o }: { order: Order }) {
  const [shown, setShown] = useState(false);
  const collected = o.collectedAt !== null;
  return (
    <section aria-labelledby="pickup-title" className="relative rounded-3xl border border-foreground p-5 sm:p-6">
      {/* The ticket while the bag is on its way; a receipt once it's collected. */}
      <Artifact
        name={collected || o.status === "COMPLETED" ? "receipt" : "pickup-ticket"}
        size={48}
        className="absolute top-4 right-4 sm:top-5 sm:right-5"
      />
      <h2 id="pickup-title" className="pr-14 text-sm font-medium text-secondary">
        Pick up at
      </h2>
      <p className="mt-1 flex items-start gap-2 pr-14 text-2xl font-semibold tracking-tight">
        <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0" />
        {o.hub.name}
      </p>
      {o.hub.location ? <p className="mt-1 text-[15px] text-secondary">{o.hub.location}. {o.hub.access}.</p> : null}

      <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-border pt-5">
        <div>
          <dt className="text-sm text-secondary">Your bag tag</dt>
          <dd className="mt-1 text-3xl font-semibold tracking-tight">{o.bagTag}</dd>
        </div>
        <div>
          <dt className="text-sm text-secondary">Pickup code</dt>
          <dd className={`mt-1 text-3xl font-semibold tracking-[0.2em] tabular-nums ${collected ? "text-secondary line-through" : ""}`}>
            {collected ? "Used" : shown ? o.pickupCode : "••••"}
          </dd>
        </div>
      </dl>
      {collected ? (
        <p className="mt-4 flex items-center gap-2 text-[15px] font-medium">
          <Check aria-hidden="true" className="size-4 text-success" strokeWidth={2.5} />
          Collected at {clock(o.collectedAt)}
        </p>
      ) : (
        <>
          <button
            type="button"
            aria-pressed={shown}
            onClick={() => setShown((v) => !v)}
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
          >
            {shown ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            {shown ? "Hide code" : "Show code"}
          </button>
          <p className="mt-3 text-sm text-secondary">
            Only you can see this code. Show it to hub staff when you collect, and don&apos;t share it in group chats.
          </p>
        </>
      )}
    </section>
  );
}

const ASSISTANCE: { id: PickupAssistance; label: string; body: string }[] = [
  { id: "NONE", label: "Standard pickup", body: "Collect from the hub counter." },
  { id: "STEP_FREE", label: "Step-free handover", body: "Staff bring your bag to the step-free entrance." },
  { id: "STAFF_HANDOFF", label: "Hold with staff", body: "Staff keep your bag safe if you're running late." },
  { id: "ALTERNATE_HUB", label: "Another hub", body: "Send your bag to a different hub on campus." },
];


function Assistance({
  order: o,
  pending,
  onSave,
}: {
  order: Order;
  pending: boolean;
  onSave: (assistance: PickupAssistance, alternateHubId: string | null) => Promise<boolean>;
}) {
  const id = useId();
  const [choice, setChoice] = useState<PickupAssistance>(o.pickupAssistance);
  // Another hub means any campus hub other than the pool's own.
  const alternates = DEMO_CAMPUS.hubs.filter((h) => h.id !== o.hubId);
  const [hub, setHub] = useState<string>(o.alternateHubId ?? alternates[0]?.id ?? "");
  const [saved, setSaved] = useState(false);
  const dirty = choice !== o.pickupAssistance || (choice === "ALTERNATE_HUB" && hub !== o.alternateHubId);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const ok = await onSave(choice, choice === "ALTERNATE_HUB" ? hub : null);
    setSaved(ok);
  };

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-border p-5 sm:p-6">
      <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight">
        Pickup help
      </h2>
      <p className="mt-1 text-sm text-secondary">
        {o.assistanceEditable
          ? "Change how you collect until the delivery leaves the restaurant."
          : "The delivery has left, so pickup options are locked. Ask hub staff if you need help."}
      </p>
      <form onSubmit={(e) => void submit(e)} className="mt-4">
        <fieldset disabled={!o.assistanceEditable || pending} className="space-y-2">
          <legend className="sr-only">Pickup option</legend>
          {ASSISTANCE.map((a) => (
            <label
              key={a.id}
              className="option-card relative flex cursor-pointer flex-col rounded-xl border border-border px-4 py-3 has-[:checked]:border-foreground has-[:checked]:bg-elevated has-[:disabled]:cursor-not-allowed has-[:disabled]:text-secondary"
            >
              <input
                type="radio"
                name={`${id}-assistance`}
                checked={choice === a.id}
                onChange={() => {
                  setChoice(a.id);
                  setSaved(false);
                }}
                className="absolute inset-0 cursor-[inherit] opacity-0"
              />
              <span className="font-medium">{a.label}</span>
              <span className="text-sm text-secondary">{a.body}</span>
            </label>
          ))}
          {choice === "ALTERNATE_HUB" ? (
            <div className="pt-2">
              <label htmlFor={`${id}-hub`} className="text-[15px] font-medium">
                Deliver to
              </label>
              <select
                id={`${id}-hub`}
                value={hub}
                onChange={(e) => setHub(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-xl border border-border-strong bg-background px-3 text-base"
              >
                {alternates.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} · {h.access}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-sm text-secondary">
                Your bag travels with the same delivery. The hub change is shown here before you save it.
              </p>
            </div>
          ) : null}
        </fieldset>
        {o.assistanceEditable ? (
          <div className="mt-4 flex items-center gap-4">
            <button
              type="submit"
              disabled={!dirty || pending}
              className="inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background disabled:opacity-40"
            >
              {pending ? "Saving…" : "Save pickup option"}
            </button>
            <p aria-live="polite" className="text-sm text-secondary">
              {saved ? "Saved." : ""}
            </p>
          </div>
        ) : null}
      </form>
    </section>
  );
}

const TRACK: { status: OrderStatus; title: string }[] = [
  { status: "PREPARING", title: "Preparing at the restaurant" },
  { status: "OUT_FOR_DELIVERY", title: "One consolidated delivery" },
  { status: "AT_HUB", title: "Arrived at the hub" },
  { status: "COMPLETED", title: "Collected by you" },
];

function Tracking({ order: o, restaurant }: { order: Order; restaurant: string }) {
  const times = new Map(o.timeline.map((t) => [t.status, t.at]));
  const reachedIndex = TRACK.reduce((n, step, i) => (times.get(step.status) || (step.status === "COMPLETED" && o.collectedAt) ? i : n), -1);
  const leg = o.status === "CONFIRMED" || o.status === "PREPARING" ? 0 : o.status === "OUT_FOR_DELIVERY" ? 1 : 2;
  return (
    <section aria-labelledby="tracking-title" className="rounded-2xl border border-border p-5 sm:p-6">
      <h2 id="tracking-title" className="text-lg font-semibold tracking-tight">
        Delivery to {o.hub.name}
      </h2>

      {/* Consolidated drop: one trip carries every student's bag. Not a map or live position. */}
      <div className="mt-5" aria-label={`One trip carrying ${o.participants} bags from ${restaurant} to ${o.hub.name}`} role="img">
        <div className="flex items-center gap-2">
          <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${leg === 0 ? "bg-foreground text-background" : "bg-surface"}`}>
            <Store aria-hidden="true" className="size-5" />
          </span>
          <div className="relative h-1 flex-1 rounded-full bg-surface">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-brand transition-[width] duration-700 ease-out"
              style={{ width: leg === 0 ? "0%" : leg === 1 ? "50%" : "100%" }}
            />
          </div>
          <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${leg === 2 ? "bg-foreground text-background" : "bg-surface"}`}>
            <MapPin aria-hidden="true" className="size-5" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
          {Array.from({ length: o.participants }, (_, i) => {
            const mine = i === 0;
            return (
              <span
                key={i}
                className={`flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold ${
                  mine ? "bg-brand text-white dark:text-[#141414]" : "bg-surface text-secondary"
                }`}
              >
                <ShoppingBag className="size-3.5" />
                {mine ? o.bagTag : null}
              </span>
            );
          })}
        </div>
        <p className="mt-2 text-center text-sm text-secondary">
          1 trip · {o.participants} bags, each tagged for its student
          {o.collectedBags > 0 ? ` · ${o.collectedBags} collected` : ""}
        </p>
      </div>

      <ol className="mt-6 space-y-0">
        {TRACK.map((step, i) => {
          const at = step.status === "COMPLETED" ? o.collectedAt : (times.get(step.status) ?? null);
          const done = i <= reachedIndex;
          const current = i === reachedIndex + 1;
          return (
            <li key={step.status} aria-current={current ? "step" : undefined} className="relative flex gap-3 pb-5 last:pb-0">
              {i < TRACK.length - 1 ? (
                <span aria-hidden="true" className={`absolute top-6 left-[11px] h-[calc(100%-1.25rem)] w-0.5 ${done ? "bg-foreground" : "bg-border"}`} />
              ) : null}
              <span
                aria-hidden="true"
                className={`relative flex size-6 shrink-0 items-center justify-center rounded-full ${
                  done ? "bg-foreground text-background" : current ? "border-2 border-foreground bg-background" : "border border-border-strong bg-background"
                }`}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : null}
              </span>
              <div>
                <p className={done || current ? "font-medium" : "text-secondary"}>
                  {step.title === "Arrived at the hub" ? `Arrived at ${o.hub.name}` : step.title}
                  {done ? <span className="sr-only">, done</span> : null}
                </p>
                <p className="text-sm text-secondary">{at ? clock(at) : current ? "Next" : "Later"}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Simulated hub handoff: stands in for staff entering the student's code. */
function Handoff({ order: o, pending, onCollect }: { order: Order; pending: boolean; onCollect: (code: string) => Promise<boolean> }) {
  const id = useId();
  const [code, setCode] = useState("");
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl bg-elevated p-5 sm:p-6">
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        Hub handoff
        <DemoBadge />
      </h2>
      <p className="mt-1 text-sm text-secondary">
        At the hub, staff enter your code to release bag {o.bagTag}. Try it here. {o.pickupAttemptsRemaining} attempts left.
      </p>
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void onCollect(code).then((ok) => ok && setCode(""));
        }}
      >
        <div>
          <label htmlFor={`${id}-code`} className="text-[15px] font-medium">
            Pickup code
          </label>
          <input
            id={`${id}-code`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="mt-1.5 block h-12 w-36 rounded-xl border border-border-strong bg-background px-4 text-lg tracking-[0.2em] tabular-nums"
          />
        </div>
        <button
          type="submit"
          disabled={pending || code.length === 0 || o.pickupAttemptsRemaining <= 0}
          className="inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background disabled:opacity-50"
        >
          {pending ? "Checking…" : "Release bag"}
        </button>
      </form>
    </section>
  );
}
