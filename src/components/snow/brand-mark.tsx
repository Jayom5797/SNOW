export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <img
      src="/brand/snow-logo-mark.png"
      alt=""
      aria-hidden="true"
      width={28}
      height={14}
      className={className}
    />
  );
}
