import { useState } from "react";
import { useResource } from "../data";
import { Loading, Modal, Warning } from "../components/ui";
import { type Source, endpoint } from "./source";

type Passage = { text: string; cards: string[]; suggestions: string[] };
export function SourcePassages({
  source,
  close,
}: {
  source: Source;
  close: () => void;
}) {
  const { data, error, refresh } = useResource<Passage[]>(
    endpoint(source) + "/passages",
  );
  const [unlinked, filter] = useState(false);
  const missing = (p: Passage) => !p.cards.length && !p.suggestions.length;
  return (
    <Modal title="Source passages" close={close}>
      <div>
        <h3>{source.title}</h3>
        <p className="note">
          Each link shows which passage a card came from. The same idea may
          appear in other passages.
        </p>
      </div>
      {source.changed && (
        <p className="warning">
          This page has changed. Sync to see the latest version.
        </p>
      )}
      <Warning message={error} retry={refresh} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={unlinked}
              onChange={(e) => filter(e.target.checked)}
            />
            Unlinked passages only ({data.filter(missing).length} of{" "}
            {data.length})
          </label>
          <div className="passages">
            {data
              .filter((p) => !unlinked || missing(p))
              .map((p, i) => (
                <article key={i}>
                  <p>{p.text}</p>
                  {p.cards.map((card, j) => (
                    <small key={j}>
                      <b>Card</b> · {card}
                    </small>
                  ))}
                  {p.suggestions.map((card, j) => (
                    <small key={j}>
                      <b>Suggestion</b> · {card}
                    </small>
                  ))}
                  {missing(p) && <small>Unlinked</small>}
                </article>
              ))}
            {unlinked && !data.some(missing) && <p>All passages have links.</p>}
          </div>
        </>
      )}
    </Modal>
  );
}
