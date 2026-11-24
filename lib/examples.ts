export type ExampleAddress = {
  /** What to look at in the result. */
  label: string;
  /** Street address shown on the button; the label says where it is. */
  street: string;
  /** Sent to the geocoder. */
  address: string;
};

// Real homes the Census geocoder places in a covered county, each close to a different kind of site.
export const EXAMPLE_ADDRESSES: readonly ExampleAddress[] = [
  { label: "Data Center Alley", street: "20686 Tally Ho Ct", address: "20686 Tally Ho Ct, Ashburn, VA 20147" },
  { label: "Tysons", street: "8202 Westwood Mews Ct", address: "8202 Westwood Mews Ct, Vienna, VA 22182" },
  { label: "PW Digital Gateway", street: "16599 Nicarter Ln", address: "16599 Nicarter Ln, Gainesville, VA 20155" },
];
