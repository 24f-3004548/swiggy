import type { Metadata } from "next";
import { PHOTO_CREDITS } from "@/lib/client/photo-credits";

export const metadata: Metadata = { title: "Photo credits" };

export default function CreditsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-8 pb-12 sm:px-6 lg:px-8 lg:pt-10">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Photo credits</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-secondary">
        Food photographs come from Wikimedia Commons and are representative, not a restaurant&apos;s actual
        plating. They were cropped, resized and converted to WebP. ShareAlike photos are shared under the same
        licence.
      </p>
      <ul className="mt-8 divide-y divide-border">
        {PHOTO_CREDITS.map((c) => (
          <li key={c.title} className="py-4 text-[15px]">
            <p className="font-medium">{c.depicts}</p>
            <p className="mt-1 text-sm text-secondary">
              <a href={c.source} className="underline underline-offset-4 hover:text-foreground">
                {c.title}
              </a>{" "}
              by {c.author} ·{" "}
              <a href={c.licenseUrl ?? undefined} className="underline underline-offset-4 hover:text-foreground">
                {c.license}
              </a>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
