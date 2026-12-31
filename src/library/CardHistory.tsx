import { useState } from "react";
import { Pencil } from "lucide-react";
import {
  count,
  formatTime,
  type Card,
  type Rating,
  useResource,
} from "../data";
import { Loading, Modal, Warning } from "../components/ui";
import { MathText } from "../components/MathText";
import { Pagination } from "./Pagination";
import { RatingLabel } from "./RatingLabel";

type Review = {
  id: number;
  rating: Rating;
  reviewed_at: string;
  total: number;
};

export function CardHistory({
  card,
  timezone,
  close,
  edit,
}: {
  card: Card;
  timezone: string;
  close: () => void;
  edit: () => void;
}) {
  const [page, setPage] = useState(0);
  const size = 8;
  const { data, error, refresh, loading } = useResource<Review[]>(
    "/cards/" + card.id + "/reviews?offset=" + page * size,
  );
  const total = data?.[0]?.total ?? 0;
  return (
    <Modal title="Rating history" close={close}>
      <strong>
        <MathText text={card.question} />
      </strong>
      <Warning message={error} retry={refresh} />
      {!data && !error && <Loading />}
      {data &&
        (total ? (
          <div className="card-history">
            <small>{count(total, "rating", "ratings")}</small>
            {!card.last_rating && (
              <p className="note">
                These ratings are from before the intervals were reset.
              </p>
            )}
            <ol>
              {data.map((review) => (
                <li key={review.id} className="between">
                  <time dateTime={review.reviewed_at}>
                    {new Date(review.reviewed_at).toLocaleString("en-US", {
                      timeZone: timezone,
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </time>
                  <RatingLabel rating={review.rating} />
                </li>
              ))}
            </ol>
            {total > size && (
              <Pagination
                page={page}
                setPage={setPage}
                size={size}
                total={total}
                loading={loading}
              />
            )}
          </div>
        ) : (
          <p>No ratings yet.</p>
        ))}
      {card.status === "paused" ? (
        <p>Card paused.</p>
      ) : (
        card.due_at && (
          <p>Next review scheduled for {formatTime(card.due_at, timezone)}.</p>
        )
      )}
      <div className="actions right">
        <button className="plain compact" onClick={close}>
          Back to list
        </button>
        <button className="secondary compact" onClick={edit}>
          <Pencil size={16} />
          Edit card
        </button>
      </div>
    </Modal>
  );
}
