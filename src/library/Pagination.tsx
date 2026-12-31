import { ArrowLeft, ArrowRight } from "lucide-react";

export function Pagination({
  page,
  setPage,
  size,
  total,
  loading,
}: {
  page: number;
  setPage: (page: number) => void;
  size: number;
  total: number;
  loading: boolean;
}) {
  const first = page * size + 1;
  const last = Math.min(total, (page + 1) * size);
  return (
    <div className="between pagination">
      <small aria-live="polite">
        {first === last ? first : first + "–" + last} of {total}
      </small>
      {total > size && (
        <div className="actions">
          <button
            className="secondary icon"
            aria-label="Previous page"
            disabled={!page || loading}
            onClick={() => setPage(page - 1)}
          >
            <ArrowLeft />
          </button>
          <button
            className="secondary icon"
            aria-label="Next page"
            disabled={last >= total || loading}
            onClick={() => setPage(page + 1)}
          >
            <ArrowRight />
          </button>
        </div>
      )}
    </div>
  );
}
