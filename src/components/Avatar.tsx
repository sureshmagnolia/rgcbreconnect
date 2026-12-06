/* eslint-disable @next/next/no-img-element -- tiny inline data URLs; next/image adds nothing here */
export function Avatar({ src, name, size = 48 }: { src?: string | null; name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const style = { width: size, height: size };
  return src ? (
    <img src={src} alt={name} style={style} className="shrink-0 rounded-full object-cover ring-1 ring-stone-200" />
  ) : (
    <span style={{ ...style, fontSize: size * 0.38 }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-700">
      {initials}
    </span>
  );
}
