import { Check, RotateCcw } from "lucide-react";
import { ratings, type Rating } from "../data";

export function RatingLabel({ rating }: { rating: Rating }) {
  const Icon = rating === 1 ? RotateCcw : Check;
  return (
    <b className={"rating-label " + (rating === 1 ? "peach" : "mint")}>
      <Icon size={15} />
      {ratings[rating - 1].name}
    </b>
  );
}
