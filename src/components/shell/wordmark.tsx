import Image from "next/image";
import Link from "next/link";

export function Wordmark() {
  return (
    <Link href="/" aria-label="Swiggy Quad home"
      className="inline-flex items-center rounded-xl bg-[#191715] py-1 pr-3 pl-1 text-[15px] font-extrabold tracking-tight">
      <Image src="/quad-bag.svg" width={36} height={36} alt="" />
      <span className="flex flex-col leading-[1.02]">
        <span className="text-[#ff903a]">Swiggy</span>
        <span className="text-white">Quad</span>
      </span>
    </Link>
  );
}
