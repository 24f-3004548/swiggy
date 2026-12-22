"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { Check, ChevronLeft, Info, Minus, Plus, TriangleAlert, X } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { formatRemaining, useRemaining } from "@/components/pools/countdown";
import { usePools } from "@/components/pools/pools-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { MAX_PORTIONS, type Checkout, type SharedDish } from "@/lib/client/order-types";
import { DEMO_CAMPUS } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { ShareBreakdown } from "./share-breakdown";
import { useCheckout, type Notice } from "./use-orders";

export function CheckoutSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading checkout" className="motion-safe:animate-pulse">
      <div className="h-10 w-56 rounded-lg bg-surface" />
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <div className="h-28 rounded-2xl bg-surface" />
          <div className="h-40 rounded-2xl bg-surface" />
        </div>
        <div className="h-96 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

export function CheckoutView() {
  const params = useSearchParams();
  return (
    <RequireHub fallback={<CheckoutSkeleton />}>
      {() => <CheckoutForPool requested={params.get("pool")} />}
    </RequireHub>
  );
}

function CheckoutForPool({ requested }: { requested: string | null }) {
  const { lockedMembership, list } = usePools();
  const poolId = requested ?? lockedMembership?.id ?? null;
  if (!poolId) {
    if (list.status === "loading") return <CheckoutSkeleton />;
    return (
      <StatePanel
        headingLevel={1}
        title="Nothing to check out yet"
        body="Checkout opens for everyone in a pool when it locks at its deadline. You'll review and confirm your own share there."
        action={{ label: "See pools", href: "/pools" }}
        secondary={{ label: "Your orders", href: "/orders" }}
      />
    );
  }
  return <CheckoutPage poolId={poolId} />;
}

const STEPS = ["Locked quote", "Confirm your share", "Simulated payment", "Order placed"] as const;

function stepOf(c: Checkout) {
  if (c.status === "CONFIRMED") return 3;
  if (c.myState === "PAID") return 3;
  if (c.myState === "CONFIRMED") return c.status === "AWAITING_PAYMENT" ? 2 : 1;
  return 1;
}

function CheckoutPage({ poolId }: { poolId: string }) {
  const checkout = useCheckout(poolId);
  const { catalog } = useMarketplace();
  const c = checkout.data;
  const remaining = useRemaining(c?.confirmDeadline ?? new Date(0).toISOString());

  if (!c) {
    if (checkout.loadError) {
      const notOpen = checkout.loadError.code === "checkout_closed";
      return (
        <StatePanel
          tone={notOpen ? "neutral" : "error"}
          headingLevel={1}
          title={notOpen ? "Checkout isn't open yet" : "Couldn't load checkout"}
          body={checkout.loadError.message}
          action={notOpen ? { label: "Back to the pool", href: `/pools/${poolId}` } : { label: "Try again", onClick: checkout.retry }}
          secondary={{ label: "See pools", href: "/pools" }}
        />
      );
    }
    return <CheckoutSkeleton />;
  }

  const restaurant = catalog.status === "ready" ? catalog.restaurantsById.get(c.restaurantId)?.name : undefined;
  const hub = DEMO_CAMPUS.hubs.find((h) => h.id === c.hubId);
  const open = (c.status === "AWAITING_CONFIRMATION" || c.status === "AWAITING_PAYMENT") && c.myState !== "WITHDRAWN";
  const busy = checkout.pending !== null;
  const step = stepOf(c);

  return (
    <div>
      <Link
        href={`/pools/${poolId}`}
        className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-[15px] text-secondary hover:text-foreground"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Pool
      </Link>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Checkout
            <DemoBadge label="Simulated payment" />
          </h1>
          <p className="mt-1.5 text-[15px] text-secondary">
            {restaurant ?? "Restaurant"} pool · pickup at {hub?.name ?? "your hub"} · quote v{c.quoteVersion}
          </p>
        </div>
        {open && remaining !== null ? (
          <p className="text-[15px] text-secondary sm:text-right">
            {remaining > 0 ? (
              <>
                Confirm and pay within{" "}
                <span className="font-semibold text-foreground tabular-nums">{formatRemaining(remaining)}</span>
              </>
            ) : (
              "The confirmation window has closed."
            )}
          </p>
        ) : null}
      </header>

      <ol aria-label="Checkout steps" className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, index) => {
          const done = index < step || (index === 3 && c.status === "CONFIRMED");
          const current = index === step && c.status !== "CONFIRMED";
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm ${
                current ? "border-foreground font-semibold" : done ? "border-border" : "border-border text-secondary"
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex size-5 shrink-0 items-center justify-center rounded-full text-xs ${
                  done ? "bg-foreground text-background" : current ? "border border-foreground" : "border border-border-strong"
                }`}
              >
                {done ? <Check className="size-3" strokeWidth={3} /> : index + 1}
              </span>
              {label}
              {done ? <span className="sr-only">, done</span> : null}
            </li>
          );
        })}
      </ol>

      {checkout.reconnecting ? (
        <p role="status" className="mt-5 rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
          Reconnecting. Showing the last checkout we loaded.{" "}
          <button type="button" onClick={checkout.retry} className="font-medium text-foreground underline underline-offset-4">
            Try now
          </button>
        </p>
      ) : null}

      {c.previousShare && c.myShare ? (
        <div role="status" className="mt-5 flex gap-3 rounded-xl border border-foreground bg-elevated p-4 text-[15px]">
          <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <p>
            <span className="font-semibold">Your share changed</span> from{" "}
            <span className="tabular-nums line-through decoration-1">{formatRupees(c.previousShare.totalPaise)}</span> to{" "}
            <span className="font-semibold tabular-nums">{formatRupees(c.myShare.totalPaise)}</span>.{" "}
            {c.changeReason ?? ""} Your earlier confirmation no longer counts, so review and confirm again.
          </p>
        </div>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="space-y-8">
          <Progress checkout={c} />
          <SplitChoice checkout={c} disabled={!open || busy} onChoose={checkout.setEqual} />
          <SharedDishes
            checkout={c}
            disabled={!open || busy}
            pendingKey={checkout.pending}
            onPortions={checkout.setPortions}
          />
          {open ? <Withdraw checkout={c} busy={busy} onWithdraw={checkout.withdraw} /> : null}
        </div>

        <aside
          aria-labelledby="your-share-title"
          className="rounded-2xl border border-border p-5 sm:p-6 lg:sticky lg:top-[calc(var(--nav-height)+1.5rem)]"
        >
          <h2 id="your-share-title" className="text-lg font-semibold tracking-tight">
            Your share
          </h2>
          {c.myShare ? (
            <>
              <p className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">{formatRupees(c.myShare.totalPaise)}</p>
              <p className="mt-1 text-sm text-secondary">
                Order total {formatRupees(c.orderTotalPaise)} for {c.participants} students. Other students&apos; items stay
                private.
              </p>
              <div className="mt-5">
                <ShareBreakdown
                  share={c.myShare}
                  splitMode={c.splitMode}
                  participants={c.participants}
                  orderTotalPaise={c.orderTotalPaise}
                  discountLabel={c.discount?.label}
                  stale={busy}
                />
              </div>
            </>
          ) : null}
          <div className="mt-6">
            <PrimaryAction checkout={c} busy={busy} pending={checkout.pending} onConfirm={checkout.confirm} onPay={checkout.pay} />
            <NoticeBox notice={checkout.notice} onDismiss={checkout.dismissNotice} />
          </div>
        </aside>
      </div>
    </div>
  );
}

function Progress({ checkout: c }: { checkout: Checkout }) {
  return (
    <section aria-labelledby="progress-title">
      <h2 id="progress-title" className="text-lg font-semibold tracking-tight">
        Everyone&apos;s progress
      </h2>
      <p className="mt-1 text-sm text-secondary">Counts only. Nobody sees who has confirmed or paid.</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          ["Students", c.participants],
          ["Confirmed", c.confirmed],
          ["Paid", c.paid],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-elevated px-3 py-3">
            <dt className="text-sm text-secondary">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {value}
              {label !== "Students" ? <span className="text-base font-normal text-secondary"> / {c.participants}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SplitChoice({
  checkout: c,
  disabled,
  onChoose,
}: {
  checkout: Checkout;
  disabled: boolean;
  onChoose: (equal: boolean) => Promise<boolean>;
}) {
  const options = [
    {
      equal: false,
      title: "Itemized",
      body: "Pay for your own dishes, your portions of shared dishes and one delivery share.",
    },
    {
      equal: true,
      title: "Equal",
      body: `Split the whole order evenly between ${c.participants} students.`,
    },
  ];
  return (
    <fieldset disabled={disabled}>
      <legend className="text-lg font-semibold tracking-tight">How to split</legend>
      <p className="mt-1 text-sm text-secondary">
        Equal applies only when everyone agrees. {c.equalAgreed} of {c.participants} agreed. Changing this re-quotes the
        order and everyone confirms again.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.title}
            className="option-card relative flex cursor-pointer flex-col rounded-xl border border-border px-4 py-3 transition-colors hover:border-foreground has-[:checked]:border-foreground has-[:checked]:bg-elevated has-[:disabled]:cursor-not-allowed"
          >
            <input
              type="radio"
              name="split"
              checked={c.myEqualVote === o.equal}
              onChange={() => void onChoose(o.equal)}
              className="absolute inset-0 cursor-[inherit] opacity-0"
            />
            <span className="font-semibold">
              {o.title}
              {c.splitMode === (o.equal ? "EQUAL" : "ITEMIZED") ? (
                <span className="font-normal text-secondary"> · in use</span>
              ) : null}
            </span>
            <span className="text-sm text-secondary">{o.body}</span>
          </label>
        ))}
      </div>
      {c.myEqualVote && c.splitMode === "ITEMIZED" ? (
        <p className="mt-2 text-sm text-secondary">You voted for equal. Itemized stays in use until everyone agrees.</p>
      ) : null}
    </fieldset>
  );
}

function SharedDishes({
  checkout: c,
  disabled,
  pendingKey,
  onPortions,
}: {
  checkout: Checkout;
  disabled: boolean;
  pendingKey: string | null;
  onPortions: (itemId: string, portions: number) => Promise<boolean>;
}) {
  const ownLines = c.myShare?.lines.filter((l) => l.kind === "OWN") ?? [];
  const others = c.sharedDishes.filter((d) => !d.sharedByMe);
  const mine = c.sharedDishes.filter((d) => d.sharedByMe);

  return (
    <section aria-labelledby="shared-title">
      <h2 id="shared-title" className="text-lg font-semibold tracking-tight">
        Shared dishes
      </h2>
      <p className="mt-1 text-sm text-secondary">
        A shared dish is split by portions claimed, including its packaging and tax. Nobody sees who claimed what.
      </p>

      {others.length + mine.length === 0 ? (
        <p className="mt-3 text-[15px] text-secondary">No dishes are being shared in this order.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
          {[...others, ...mine].map((dish) => (
            <SharedRow
              key={dish.itemId}
              dish={dish}
              disabled={disabled}
              busy={pendingKey === `shared:${dish.itemId}`}
              onPortions={onPortions}
            />
          ))}
        </ul>
      )}

      {ownLines.length > 0 && !disabled ? (
        <div className="mt-4">
          <h3 className="text-[15px] font-semibold">Share one of your dishes</h3>
          <ul className="mt-2 space-y-2">
            {ownLines.map((l) => (
              <li key={l.itemId} className="flex flex-wrap items-center justify-between gap-3 text-[15px]">
                <span>
                  {l.quantity} × {l.name}
                </span>
                <button
                  type="button"
                  onClick={() => void onPortions(l.itemId, 1)}
                  className="inline-flex h-10 items-center rounded-xl border border-border-strong px-3 text-sm font-semibold hover:border-foreground"
                >
                  Share this dish
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function SharedRow({
  dish,
  disabled,
  busy,
  onPortions,
}: {
  dish: SharedDish;
  disabled: boolean;
  busy: boolean;
  onPortions: (itemId: string, portions: number) => Promise<boolean>;
}) {
  const min = dish.sharedByMe ? 1 : 0;
  const others = dish.totalPortions - dish.myPortions;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="font-medium">
          {dish.quantity > 1 ? `${dish.quantity} × ` : ""}
          {dish.name}
        </p>
        <p className="text-sm text-secondary">
          {dish.sharedByMe ? "You shared this. " : ""}
          {others} {others === 1 ? "portion" : "portions"} claimed by others · you have {dish.myPortions}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <div role="group" aria-label={`${dish.name} portions`} className="inline-flex h-10 items-center rounded-xl border border-border-strong">
          <button
            type="button"
            disabled={disabled || busy || dish.myPortions <= min}
            onClick={() => void onPortions(dish.itemId, dish.myPortions - 1)}
            aria-label={`One fewer portion of ${dish.name}`}
            className="flex h-full w-10 items-center justify-center rounded-l-xl hover:bg-elevated disabled:opacity-40"
          >
            <Minus aria-hidden="true" className="size-4" />
          </button>
          <output aria-live="polite" className="min-w-6 text-center font-semibold tabular-nums">
            {dish.myPortions}
          </output>
          <button
            type="button"
            disabled={disabled || busy || dish.myPortions >= MAX_PORTIONS}
            onClick={() => void onPortions(dish.itemId, dish.myPortions + 1)}
            aria-label={`One more portion of ${dish.name}`}
            className="flex h-full w-10 items-center justify-center rounded-r-xl hover:bg-elevated disabled:opacity-40"
          >
            <Plus aria-hidden="true" className="size-4" />
          </button>
        </div>
        {dish.sharedByMe && !disabled ? (
          <button
            type="button"
            onClick={() => void onPortions(dish.itemId, 0)}
            className="h-10 text-sm font-medium underline underline-offset-4"
          >
            Make private
          </button>
        ) : null}
      </div>
    </li>
  );
}

function PrimaryAction({
  checkout: c,
  busy,
  pending,
  onConfirm,
  onPay,
}: {
  checkout: Checkout;
  busy: boolean;
  pending: string | null;
  onConfirm: () => Promise<boolean>;
  onPay: () => Promise<boolean>;
}) {
  const primary =
    "inline-flex h-12 w-full items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-wait disabled:opacity-70";

  if (c.status === "CONFIRMED" && c.orderId) {
    return (
      <div role="status">
        <p className="flex items-center gap-2 text-[15px] font-semibold">
          <Check aria-hidden="true" className="size-5 text-success" strokeWidth={2.5} />
          Order placed
        </p>
        <p className="mt-1 text-sm text-secondary">Everyone paid. Your private pickup code is on the order page.</p>
        <Link href={`/orders/${c.orderId}`} className={`${primary} mt-4`}>
          Track your order
        </Link>
      </div>
    );
  }
  if (c.myState === "WITHDRAWN") {
    return (
      <p className="text-[15px]">
        You withdrew from this order. Nothing was charged and your cart is kept.{" "}
        <Link href="/pools" className="font-medium underline underline-offset-4">
          See pools
        </Link>
      </p>
    );
  }
  if (c.status === "CANCELLED") {
    return (
      <p className="text-[15px]">
        This checkout was cancelled before everyone paid. Nothing was charged and your cart is kept.{" "}
        <Link href="/pools" className="font-medium underline underline-offset-4">
          Start or join another pool
        </Link>
      </p>
    );
  }
  if (!c.myShare) return null;
  const amount = formatRupees(c.myShare.totalPaise);

  if (c.myState === "PENDING") {
    return (
      <>
        <button type="button" disabled={busy} onClick={() => void onConfirm()} className={primary}>
          {pending === "confirm" ? "Confirming…" : `Confirm ${amount}`}
        </button>
        <p className="mt-2 text-sm text-secondary">
          Confirming agrees to this exact amount for quote v{c.quoteVersion}. Payment opens once everyone confirms. If
          the amount changes, you&apos;ll be asked again.
        </p>
      </>
    );
  }
  if (c.myState === "CONFIRMED" && c.status === "AWAITING_PAYMENT") {
    return (
      <>
        <button type="button" disabled={busy} onClick={() => void onPay()} className={primary}>
          {pending === "pay" ? "Paying…" : `Pay ${amount}`}
        </button>
        <p className="mt-2 text-sm text-secondary">
          Simulated payment. No card or UPI details are asked for and no money moves.
        </p>
      </>
    );
  }
  if (c.myState === "CONFIRMED") {
    const waiting = c.participants - c.confirmed;
    return (
      <p role="status" className="text-[15px]">
        <span className="font-semibold">You confirmed {amount}.</span> Waiting for {waiting} more{" "}
        {waiting === 1 ? "student" : "students"} to confirm.
      </p>
    );
  }
  const waiting = c.participants - c.paid;
  return (
    <p role="status" className="text-[15px]">
      <span className="font-semibold">Paid {amount} (simulated).</span> Waiting for {waiting} more{" "}
      {waiting === 1 ? "student" : "students"} to pay.
    </p>
  );
}

function Withdraw({ checkout: c, busy, onWithdraw }: { checkout: Checkout; busy: boolean; onWithdraw: () => Promise<boolean> }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [working, setWorking] = useState(false);
  const remaining = c.participants - 1;
  return (
    <div className="border-t border-border pt-6">
      <button
        ref={triggerRef}
        type="button"
        disabled={busy}
        onClick={() => dialogRef.current?.showModal()}
        className="h-11 text-[15px] font-medium text-error underline underline-offset-4 disabled:opacity-50"
      >
        Withdraw from this order
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="withdraw-title"
        onClose={() => triggerRef.current?.focus()}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-raised p-6 text-foreground"
      >
        <h2 id="withdraw-title" className="text-xl font-semibold tracking-tight">
          Withdraw from this order?
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-secondary">
          {remaining >= 2
            ? `The other ${remaining} students' amounts will be re-quoted, so delivery may cost them more, and they'll need to confirm again.`
            : "Only one student would be left, so this pooled order will be cancelled for everyone."}{" "}
          Nothing is charged to you and your cart is kept.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
          >
            Stay in order
          </button>
          <button
            type="button"
            disabled={working}
            onClick={async () => {
              setWorking(true);
              await onWithdraw();
              setWorking(false);
              dialogRef.current?.close();
            }}
            className="inline-flex h-11 items-center rounded-xl bg-error px-4 text-[15px] font-semibold text-white dark:text-[#141414] hover:bg-error/90 disabled:opacity-70"
          >
            {working ? "Withdrawing…" : "Withdraw"}
          </button>
        </div>
      </dialog>
    </div>
  );
}

export function NoticeBox({ notice, onDismiss }: { notice: Notice; onDismiss?: () => void }) {
  if (!notice) return null;
  return (
    <div
      role={notice.tone === "error" ? "alert" : "status"}
      className="mt-3 flex items-start gap-3 rounded-xl border border-border-strong bg-elevated py-3 pr-2 pl-4 text-[15px]"
    >
      {notice.tone === "error" ? (
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-error" />
      ) : (
        <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
      )}
      <p className="flex-1 py-0.5">{notice.text}</p>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="-my-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface hover:text-foreground"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Dismiss</span>
        </button>
      ) : null}
    </div>
  );
}
