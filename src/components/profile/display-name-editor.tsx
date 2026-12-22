"use client";

import { useEffect, useId, useState } from "react";
import { DISPLAY_NAME_MAX, type StudentProfile } from "@/lib/profile/types";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; profile: StudentProfile };

async function readError(response: Response): Promise<{ message: string; current?: StudentProfile }> {
  try {
    const body = (await response.json()) as { error?: { message?: string }; current?: StudentProfile };
    return { message: body.error?.message ?? "Couldn't save your name. Try again.", current: body.current };
  } catch {
    return { message: "Couldn't save your name. Try again." };
  }
}

/** Account mode only: edit the display name stored by /api/profile. */
export function DisplayNameEditor({ fallback }: { fallback: string }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/profile", { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const profile = (await response.json()) as StudentProfile;
        if (cancelled) return;
        setLoad({ status: "ready", profile });
        setValue(profile.displayName ?? "");
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (load.status !== "ready") {
    return (
      <p className="text-[15px] font-semibold">
        {fallback}
        {load.status === "error" ? <span className="ml-2 text-sm font-normal text-secondary">Name editing is unavailable right now.</span> : null}
      </p>
    );
  }

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const trimmed = value.trim();
    const response = await fetch("/api/profile", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: trimmed || null, version: load.profile.version, requestId: crypto.randomUUID() }),
    }).catch(() => null);
    setSaving(false);
    if (!response) return setMessage({ tone: "error", text: "You're offline. Try again." });
    if (response.ok) {
      const profile = (await response.json()) as StudentProfile;
      setLoad({ status: "ready", profile });
      setValue(profile.displayName ?? "");
      return setMessage({ tone: "ok", text: "Saved. It shows across Quad after a refresh." });
    }
    const { message: text, current } = await readError(response);
    if (response.status === 409 && current) {
      setLoad({ status: "ready", profile: current });
      setValue(current.displayName ?? "");
      return setMessage({ tone: "error", text: "Your profile changed elsewhere. Check the name and save again." });
    }
    setMessage({ tone: "error", text });
  };

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor={id} className="w-full text-sm text-secondary">
        Display name
      </label>
      <input
        id={id}
        value={value}
        maxLength={DISPLAY_NAME_MAX}
        onChange={(event) => setValue(event.target.value)}
        placeholder="How other students see you"
        className="h-11 min-w-0 flex-1 rounded-lg border border-border-strong bg-background px-3 text-[15px]"
        aria-describedby={`${id}-hint`}
      />
      <button
        type="submit"
        disabled={saving || value.trim() === (load.profile.displayName ?? "")}
        className="h-11 rounded-lg bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-50"
      >
        {saving ? "Saving…" : "Save"}
      </button>
      <p id={`${id}-hint`} className="w-full text-xs text-secondary">
        Letters, spaces and . &apos; - only, up to {DISPLAY_NAME_MAX} characters.
      </p>
      {message ? (
        <p role={message.tone === "error" ? "alert" : "status"} className={`w-full text-sm ${message.tone === "error" ? "text-error" : "text-success"}`}>
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
