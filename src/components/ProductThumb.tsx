/** Optional product photo with an emoji/icon fallback. */
export function ProductThumb({
  image,
  emoji,
  size = 40,
  className = '',
}: {
  image?: string;
  emoji?: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`product-thumb-img ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.max(14, Math.round(size * 0.5)) }}
      aria-hidden="true"
    >
      {image ? <img src={image} alt="" /> : <span>{emoji || '🛒'}</span>}
    </span>
  );
}
