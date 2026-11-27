export type MeaningResult =
  | {
      status: "ok";
      summary: string;
      takeaways: string[];
      basedOn: string[];
      missing: string[];
      approximateNote: string | null;
    }
  | { status: "invalid"; message: string }
  | { status: "rate_limited"; message: string }
  | { status: "unavailable"; message: string };

export const MEANING_UNAVAILABLE = "A written summary isn't available right now. The distances on the card are unchanged.";
