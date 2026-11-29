import { Icon } from './Icons';

export function RatingStars({
  value,
  onChange,
  size = 30,
  readOnly = false,
  className = '',
}: {
  value: number;
  onChange?: (stars: number) => void;
  size?: number;
  readOnly?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`rating-stars ${readOnly ? 'readonly' : ''} ${className}`}
      role={readOnly ? 'img' : 'group'}
      aria-label={readOnly ? `Rating ${value} dari 5 bintang` : 'Pilih rating 1 sampai 5 bintang'}
    >
      {[1, 2, 3, 4, 5].map((star) =>
        readOnly ? (
          <span key={star} className={`star ${star <= value ? 'on' : ''}`} aria-hidden="true">
            <Icon name="star" size={size} />
          </span>
        ) : (
          <button
            key={star}
            type="button"
            className={`star-btn ${star <= value ? 'on' : ''}`}
            onClick={() => onChange?.(star)}
            aria-label={`Beri ${star} bintang`}
            aria-pressed={star === value}
          >
            <Icon name="star" size={size} />
          </button>
        ),
      )}
    </div>
  );
}
